/** `/api/v1/admin/refresh` — how the card refresh is going, and asking for one. */

import { requestRefresh } from "@/lib/admin/refresh";
import { adminRefusal, refreshView } from "@/lib/api/admin";
import { requireAdmin } from "@/lib/api/auth";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireAdmin(req);
  return json(refreshView(langPair(new URL(req.url)).lang));
});

/** `stages` empty means all of them. */
export const POST = api(async (req) => {
  await requireAdmin(req);
  const { lang } = langPair(new URL(req.url));
  const asked = requestRefresh((await readJson(req)).stages);
  if (!asked.ok) throw adminRefusal(asked.reason, lang);
  return json(refreshView(lang), { status: 202 });
});
