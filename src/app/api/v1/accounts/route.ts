/** `/api/v1/accounts` — make an account with an invite, and sign in to it. */

import { ApiError } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { openSession } from "@/lib/api/session";
import { register } from "@/lib/auth/accounts";
import { MESSAGES } from "@/lib/i18n/messages";

export const dynamic = "force-dynamic";

export const POST = api(async (req) => {
  const body = await readJson(req);
  const text = (key: string) =>
    typeof body[key] === "string" ? (body[key] as string) : "";
  const made = await register({
    email: text("email"),
    password: text("password"),
    displayName: text("display_name"),
    invite: text("invite"),
  });
  if (!made.ok) {
    const m = MESSAGES[langPair(new URL(req.url)).lang].auth;
    throw new ApiError("INVALID_INPUT", m[made.reason]);
  }
  return json(openSession(made.user), { status: 201 });
});
