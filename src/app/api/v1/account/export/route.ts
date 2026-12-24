/** `/api/v1/account/export` — the file the website's 导出 downloads. */

import { requireCaller } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { exportUserData } from "@/lib/db/user-transfer";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const { user } = await requireCaller(req);
  return json(exportUserData(user.id, `exported by ${user.display_name}`));
});
