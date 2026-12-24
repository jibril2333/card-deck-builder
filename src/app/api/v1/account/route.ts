/** `/api/v1/account` — what the settings page says about the caller. */

import { requireCaller } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { accountView } from "@/lib/api/session";
import { isAdminUser } from "@/lib/auth/admin";
import { listCredentialsForUser } from "@/lib/auth/webauthn";
import { summarizeUserData } from "@/lib/db/user-transfer";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const { user } = await requireCaller(req);
  const { decks, cards, groups, collection, prices } = summarizeUserData(
    user.id,
  );
  return json({
    account: accountView(user),
    is_admin: isAdminUser(user),
    passkeys: listCredentialsForUser(user.id).map((c) => ({
      id: c.id,
      label: c.label || "Passkey",
      created_at: c.created_at,
      last_used_at: c.last_used_at,
    })),
    data: { decks, cards, pools: groups, collection, prices },
  });
});
