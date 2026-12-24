/**
 * Making an account and changing its password.
 *
 * The website's forms and the native API both come through here, so there is
 * one place that checks an invite and one that counts a wrong password. A
 * refusal is a key of the dictionary, for each to word in its reader's
 * language.
 */

import {
  createUser,
  findInvite,
  findUserByEmail,
  redeemInvite,
  setPassword,
  verifyPassword,
} from "./repo";
import { checkLogin, recordFailure, recordSuccess } from "./throttle";
import { MIN_PASSWORD, type User } from "./types";

type RegisterRefusal =
  | "invalidEmail"
  | "passwordTooShort"
  | "nicknameRequired"
  | "inviteRequired"
  | "inviteInvalid"
  | "inviteUsed"
  | "emailTaken"
  | "inviteRace";

export async function register(input: {
  email: string;
  password: string;
  displayName: string;
  invite: string;
}): Promise<{ ok: true; user: User } | { ok: false; reason: RegisterRefusal }> {
  const refuse = (reason: RegisterRefusal) => ({ ok: false, reason }) as const;
  const email = input.email.trim().toLowerCase();
  const displayName = input.displayName.trim();
  const code = input.invite.trim();

  if (!email || !email.includes("@")) return refuse("invalidEmail");
  if (input.password.length < MIN_PASSWORD) return refuse("passwordTooShort");
  if (!displayName) return refuse("nicknameRequired");
  if (!code) return refuse("inviteRequired");

  // Pre-check invite + email uniqueness before doing the expensive bcrypt.
  const invite = findInvite(code);
  if (!invite) return refuse("inviteInvalid");
  if (invite.used_by) return refuse("inviteUsed");
  if (await findUserByEmail(email)) return refuse("emailTaken");

  const user = await createUser({
    email,
    password: input.password,
    display_name: displayName,
  });

  // Race-safe: redeemInvite uses `WHERE used_by IS NULL` and returns false if
  // someone else just took it. Extremely unlikely (single-host deploy, and the
  // invite was validated above). The user row stays, but they get a clear
  // error and can ask for a new invite.
  if (!redeemInvite(code, user.id)) return refuse("inviteRace");
  return { ok: true, user };
}

/**
 * Change an account's password, given the one in force.
 *
 * A wrong current password counts as a failed login and is limited with them:
 * otherwise an open session would be a way to guess it without a limit.
 */
export async function changePassword(input: {
  user: User;
  current: string;
  next: string;
  /** The client's address — see `throttle.addressFrom`. */
  address: string;
  /** The session that stays signed in. */
  keepSession: string | null;
}): Promise<
  | { ok: true }
  | { ok: false; reason: "passwordTooShort" | "wrongCurrentPassword" }
  | { ok: false; reason: "tooManyAttempts"; retryAfterMs: number }
> {
  const { user } = input;
  if (input.next.length < MIN_PASSWORD) {
    return { ok: false, reason: "passwordTooShort" };
  }
  const keys = { email: user.email, address: input.address };
  const gate = checkLogin(keys);
  if (!gate.allowed) {
    return {
      ok: false,
      reason: "tooManyAttempts",
      retryAfterMs: gate.retryAfterMs,
    };
  }
  if (!(await verifyPassword(user.email, input.current))) {
    recordFailure(keys);
    return { ok: false, reason: "wrongCurrentPassword" };
  }
  recordSuccess(keys);
  await setPassword(user.id, input.next, input.keepSession);
  return { ok: true };
}
