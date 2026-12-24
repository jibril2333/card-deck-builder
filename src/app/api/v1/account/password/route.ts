/** `/api/v1/account/password` — change it, given the one in force. */

import { requireCaller } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { api, noContent, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { changePassword } from "@/lib/auth/accounts";
import { addressFrom, waitMinutes } from "@/lib/auth/throttle";
import { MESSAGES } from "@/lib/i18n/messages";

export const dynamic = "force-dynamic";

/** Every other session of the account is signed out; this one stays. */
export const PUT = api(async (req) => {
  const { user, token } = await requireCaller(req);
  const { current, next } = await readJson(req);
  const m = MESSAGES[langPair(new URL(req.url)).lang];
  const changed = await changePassword({
    user,
    current: typeof current === "string" ? current : "",
    next: typeof next === "string" ? next : "",
    address: addressFrom((n) => req.headers.get(n)),
    keepSession: token,
  });
  if (changed.ok) return noContent();
  switch (changed.reason) {
    case "tooManyAttempts":
      throw new ApiError(
        "RATE_LIMITED",
        m.auth.tooManyAttempts(waitMinutes(changed.retryAfterMs)),
        { "retry-after": String(Math.ceil(changed.retryAfterMs / 1000)) },
      );
    case "passwordTooShort":
      throw new ApiError("INVALID_INPUT", m.auth.passwordTooShort);
    case "wrongCurrentPassword":
      throw new ApiError("INVALID_CREDENTIALS", m.account.wrongCurrentPassword);
  }
});
