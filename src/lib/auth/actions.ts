"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { changePassword, register } from "./accounts";
import { verifyPassword } from "./repo";
import {
  clearSessionCookie,
  currentSessionToken,
  requireUser,
  setSessionCookie,
} from "./session";
import {
  addressFrom,
  checkLogin,
  waitMinutes,
  recordFailure,
  recordSuccess,
} from "./throttle";
import { getMessages } from "@/lib/i18n/server";

export type AuthResult = { ok: true } | { ok: false; error: string };

// ────────────────────────────────────────────────────────────────────────
// Register
// ────────────────────────────────────────────────────────────────────────

export async function registerAction(formData: FormData): Promise<AuthResult> {
  const m = await getMessages();
  const field = (name: string) => String(formData.get(name) ?? "");
  const made = await register({
    email: field("email"),
    password: field("password"),
    displayName: field("display_name"),
    invite: field("invite"),
  });
  if (!made.ok) return { ok: false, error: m.auth[made.reason] };

  await setSessionCookie(made.user.id);
  return { ok: true };
}

// ────────────────────────────────────────────────────────────────────────
// Login
// ────────────────────────────────────────────────────────────────────────

export async function loginAction(formData: FormData): Promise<AuthResult> {
  const m = await getMessages();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    return { ok: false, error: m.auth.credentialsRequired };
  }

  // Checked BEFORE the bcrypt compare: the point is to stop spending 200ms of
  // CPU per guess, not only to refuse the answer.
  const keys = { email, address: await clientAddress() };
  const gate = checkLogin(keys);
  if (!gate.allowed) {
    return {
      ok: false,
      error: m.auth.tooManyAttempts(waitMinutes(gate.retryAfterMs)),
    };
  }

  const user = await verifyPassword(email, password);
  if (!user) {
    recordFailure(keys);
    // Deliberately the same message as before, and the same one a locked-out
    // wrong password gets: which of the two fields is wrong, and whether the
    // account exists, are not things the form should say.
    return { ok: false, error: m.auth.wrongCredentials };
  }
  recordSuccess(keys);
  await setSessionCookie(user.id);
  return { ok: true };
}

/** Change the signed-in account's password, given the one in force. */
export async function changePasswordAction(input: {
  current: string;
  next: string;
}): Promise<AuthResult> {
  const user = await requireUser();
  const m = await getMessages();
  const r = await changePassword({
    ...input,
    user,
    address: await clientAddress(),
    keepSession: await currentSessionToken(),
  });
  if (r.ok) return r;
  switch (r.reason) {
    case "tooManyAttempts":
      return {
        ok: false,
        error: m.auth.tooManyAttempts(waitMinutes(r.retryAfterMs)),
      };
    case "passwordTooShort":
      return { ok: false, error: m.auth.passwordTooShort };
    case "wrongCurrentPassword":
      return { ok: false, error: m.account.wrongCurrentPassword };
  }
}

/** The client's address as the tunnel reports it — see throttle.addressFrom. */
async function clientAddress(): Promise<string> {
  const h = await headers();
  return addressFrom((name) => h.get(name));
}

// ────────────────────────────────────────────────────────────────────────
// Logout
// ────────────────────────────────────────────────────────────────────────

export async function logoutAction(): Promise<void> {
  await clearSessionCookie();
  redirect("/login");
}
