import { ntfyView, saveNtfy } from "@/lib/admin/settings";
import { isAdmin } from "@/lib/auth/admin";
import { getMessages } from "@/lib/i18n/server";

/**
 * Push-notification settings.
 *
 * The app only writes `data.nosync/ntfy.json`; the host's
 * `scripts/notify-refresh.ts` reads it at the end of a refresh. Same shape as
 * the schedule endpoint next door, and for the same reason — this container is
 * internet-facing and doesn't get to run things on the machine.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdmin())) return new Response("forbidden", { status: 403 });
  return Response.json({ config: ntfyView() });
}

export async function PUT(req: Request) {
  const m = await getMessages();
  if (!(await isAdmin())) return new Response("forbidden", { status: 403 });

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ ok: false, error: m.admin.badRequest }, { status: 400 });
  }
  const saved = saveNtfy(raw);
  if (!saved.ok) {
    return Response.json(
      { ok: false, error: m.admin[saved.reason] },
      { status: saved.reason === "badSiteUrl" ? 400 : 500 },
    );
  }
  return Response.json(saved);
}
