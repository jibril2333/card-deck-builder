/**
 * High-level auth API for Server Components and Server Actions.
 *
 * Cookie strategy:
 *   - HttpOnly + SameSite=Lax + Secure. `Secure` is dropped only when
 *     CDB_INSECURE_COOKIES=1, which is how a LAN install over plain http can
 *     log in at all — see `sessionCookieSecure`.
 *   - Stores the session token (a random base64url string). Server-side
 *     state (user_id, expiry) lives in user.sessions; cookie itself is
 *     opaque so leakage doesn't leak the user_id.
 *   - Ends after 30 days without a visit. The expiry is kept twice, and both
 *     move: `getCurrentUser()` renews the row, `src/proxy.ts` the cookie,
 *     which a Server Component is not able to set.
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  createSession as repoCreateSession,
  deleteSession as repoDeleteSession,
  findSession,
  findUserById,
  renewSession,
} from "./repo";
import { SESSION_COOKIE, sessionCookieOptions, type User } from "./types";

export async function setSessionCookie(userId: string): Promise<void> {
  const session = repoCreateSession(userId);
  const jar = await cookies();
  jar.set(
    SESSION_COOKIE,
    session.id,
    sessionCookieOptions(new Date(session.expires_at)),
  );
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  const existing = jar.get(SESSION_COOKIE)?.value;
  if (existing) repoDeleteSession(existing);
  jar.delete(SESSION_COOKIE);
}

/**
 * Reads the session cookie and resolves the current user, or null if not
 * authenticated / session expired. Counts as a visit, so it renews the session.
 *
 * Safe to call from any Server Component or Server Action. Result is NOT
 * cached across calls — every invocation hits the user.db. That's fine for
 * our scale; if it ever becomes a hot path we can wrap it in React.cache().
 */
export async function getCurrentUser(): Promise<User | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = findSession(token);
  if (!session) return null;
  try {
    renewSession(session);
  } catch (e) {
    // The session is good either way; a busy database is no reason to fail
    // the page. The next request tries again.
    console.error("[auth] could not renew the session:", e);
  }
  return findUserById(session.user_id);
}

/** The session this request came with, to spare it when the others are ended. */
export async function currentSessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

/**
 * Same as getCurrentUser() but throws if the request is unauthenticated.
 * Use in Server Actions where the operation must have an owner.
 */
export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  return user;
}

/**
 * For a PAGE that only makes sense signed in: the user, or a redirect to
 * /login that comes back to `returnTo` afterwards.
 *
 * requireUser() throws, and a page that throws renders the error boundary —
 * "an error occurred in the Server Components render" for what is just an
 * expired session (2026-09-14, a deck group opened from a link). The proxy
 * cannot stand in for this: it only sees whether a session cookie is
 * PRESENT, and a cookie for a session that expired or was deleted passes.
 */
export async function requirePageUser(returnTo: string): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return user;
}

