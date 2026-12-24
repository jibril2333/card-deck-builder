/** `/api/v1/admin/changes` — what the last refreshes changed, counted. */

import { changeRuns } from "@/lib/api/admin";
import { requireAdmin } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireAdmin(req);
  return json(changeRuns(langPair(new URL(req.url)).lang));
});
