/** `/api/v1/admin/schedule` — when the refresh runs by itself. */

import { saveSchedule } from "@/lib/admin/schedule";
import { adminRefusal, scheduleView } from "@/lib/api/admin";
import { requireAdmin } from "@/lib/api/auth";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireAdmin(req);
  return json(scheduleView(langPair(new URL(req.url)).lang));
});

export const PUT = api(async (req) => {
  await requireAdmin(req);
  const { lang } = langPair(new URL(req.url));
  if (!saveSchedule(await readJson(req))) {
    throw adminRefusal("cannotWriteSchedule", lang);
  }
  return json(scheduleView(lang));
});
