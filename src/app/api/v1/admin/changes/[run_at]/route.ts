/** `/api/v1/admin/changes/{run_at}` — every change of one refresh. */

import { runChanges } from "@/lib/api/admin";
import { requireAdmin } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";

export const dynamic = "force-dynamic";

export const GET = api<{ run_at: string }>(async (req, { params }) => {
  await requireAdmin(req);
  return json(
    runChanges(
      decodeURIComponent(params.run_at),
      langPair(new URL(req.url)).lang,
    ),
  );
});
