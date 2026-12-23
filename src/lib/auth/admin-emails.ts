/**
 * The CDB_ADMIN_EMAILS allowlist, lowercased.
 *
 * Its own file because the refresh reads it too, and `admin.ts` pulls in the
 * session — which only exists inside a request.
 */
export function adminEmails(): string[] {
  return (process.env.CDB_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}
