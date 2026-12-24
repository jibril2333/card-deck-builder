/**
 * Next 16 proxy (formerly `middleware.ts`) — sends anonymous visitors of the
 * pages in PROTECTED_RE to /login, and renews the session cookie. It looks at
 * the cookie only, never at the database: whether the session is valid is
 * checked by every Server Component through `getCurrentUser()`.
 *
 * This is fine: a stolen / forged cookie still gets through here but fails
 * at the data layer. The proxy's job is just to send anonymous users to
 * /login instead of letting them see the deck pages briefly before a
 * server-side redirect kicks in.
 */

import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  sessionCookieOptions,
} from "@/lib/auth/types";

/**
 * Routes that REQUIRE a logged-in session at the edge. Everything else is
 * publicly browsable — anon users can search cards, view deck lists, view
 * any deck detail (read-only), see the banlist + about pages. The Server
 * Actions that mutate data still call `requireUser()` themselves, so even
 * a forged anon request bouncing past the proxy can't write.
 *
 * Patterns:
 *   - `/account`              — personal settings
 *   - `/<game>/collection`    — the logged-in user's own collection
 *   - `/<game>/groups/…`      — a deck group, visible to its members only
 *
 * This only checks that a session cookie is present. A cookie for a session
 * that has expired gets through, so these pages also call requirePageUser(),
 * which sends that case to /login instead of the error page.
 *
 * (Login / register are not listed here because they're meant to be
 * accessed unauthenticated; gating them would create a redirect loop.)
 */
const PROTECTED_RE =
  /^\/(?:account(?:\/|$)|digimon\/(?:collection|groups)(?:\/|$))/;

/**
 * Opening a page, as opposed to what a page fetches by itself. Only that renews
 * the cookie: an image or a prefetch that was asked for before a login and
 * answered after it would put the old cookie back over the new one, and
 * /api/card-image is cacheable, where a session cookie must never end up.
 *
 * Told by `Accept`, because Next removes its own prefetch headers before the
 * proxy sees them and browsers send `Sec-Fetch-*` over https only.
 */
function opensPage(req: NextRequest): boolean {
  return (
    req.method === "GET" &&
    !req.nextUrl.pathname.startsWith("/api/") &&
    !!req.headers.get("accept")?.includes("text/html")
  );
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const session = req.cookies.get(SESSION_COOKIE)?.value;

  if (session || !PROTECTED_RE.test(pathname)) {
    const res = NextResponse.next();
    if (session && opensPage(req)) {
      const expires = new Date(Date.now() + SESSION_TTL_MS);
      res.cookies.set(SESSION_COOKIE, session, sessionCookieOptions(expires));
    }
    return res;
  }

  // Bounce to /login, preserving the originally requested path so we can
  // return there after login.
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("next", pathname + req.nextUrl.search);
  return NextResponse.redirect(url);
}

export const config = {
  // Run on everything except:
  //   - Next's internal asset routes (_next/static, _next/image)
  //   - The favicon
  //   - Files with a dot (assumed static)
  matcher: ["/((?!_next/|favicon\\.ico$|.*\\..*).*)"],
};
