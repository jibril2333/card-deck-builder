/** The account and session a client is handed on signing in or up. */

import { createSession } from "@/lib/auth/repo";
import type { User } from "@/lib/auth/types";

export function accountView(user: User) {
  return { id: user.id, display_name: user.display_name, email: user.email };
}

export function openSession(user: User) {
  const session = createSession(user.id);
  return {
    account: accountView(user),
    expires_at: new Date(session.expires_at).toISOString(),
    token: session.id,
  };
}
