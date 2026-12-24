/** `/api/v1/account/passkeys/{passkey_id}` — remove a passkey. */

import { requireCaller } from "@/lib/api/auth";
import { notFound } from "@/lib/api/errors";
import { api, noContent } from "@/lib/api/handler";
import { deleteCredential } from "@/lib/auth/webauthn";

export const dynamic = "force-dynamic";

export const DELETE = api<{ passkey_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  if (!deleteCredential(params.passkey_id, user.id)) {
    throw notFound((m) => m.api.noPasskey);
  }
  return noContent();
});
