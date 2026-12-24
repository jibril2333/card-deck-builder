/**
 * `/api/v1/session` — log in, read the current account, log out.
 *
 * Login reuses the website's own check end to end: the same bcrypt compare,
 * the same email/address throttle, and the same 30-day `user.sessions` row.
 * There is no app-side password store to keep in step and no second place a
 * credential could be verified less carefully than the first.
 *
 * The token IS the session id. `DELETE` removes that one row, so signing out
 * on the phone leaves the browser signed in — two devices, two sessions.
 */

import { deleteSession, findSession, verifyPassword } from "@/lib/auth/repo";
import {
  addressFrom,
  checkLogin,
  recordFailure,
  recordSuccess,
  waitMinutes,
} from "@/lib/auth/throttle";
import { requireCaller } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { api, json, noContent, readJson } from "@/lib/api/handler";
import { accountView, openSession } from "@/lib/api/session";

export const dynamic = "force-dynamic";

export const POST = api(async (req) => {
  const body = await readJson(req);
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) {
    throw new ApiError("INVALID_INPUT", (m) => m.auth.credentialsRequired);
  }

  // Checked BEFORE the bcrypt compare, as on the website: the point is to
  // stop spending 200ms of CPU per guess, not only to refuse the answer.
  const keys = { email, address: addressFrom((n) => req.headers.get(n)) };
  const gate = checkLogin(keys);
  if (!gate.allowed) {
    throw new ApiError(
      "RATE_LIMITED",
      (m) => m.auth.tooManyAttempts(waitMinutes(gate.retryAfterMs)),
      { "retry-after": String(Math.ceil(gate.retryAfterMs / 1000)) },
    );
  }

  const user = await verifyPassword(email, password);
  if (!user) {
    recordFailure(keys);
    // The same sentence whether the account exists or not.
    throw new ApiError("INVALID_CREDENTIALS", (m) => m.auth.wrongCredentials);
  }
  recordSuccess(keys);

  return json(openSession(user));
});

export const GET = api(async (req) => {
  const { user, token } = await requireCaller(req);
  const session = findSession(token)!;
  return json({
    account: accountView(user),
    expires_at: new Date(session.expires_at).toISOString(),
  });
});

export const DELETE = api(async (req) => {
  const { token } = await requireCaller(req);
  deleteSession(token);
  return noContent();
});
