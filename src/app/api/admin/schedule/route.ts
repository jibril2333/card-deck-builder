import { readSchedule, saveSchedule } from "@/lib/admin/schedule";
import { isAdmin } from "@/lib/auth/admin";
import { getMessages } from "@/lib/i18n/server";

/** The automatic refresh's schedule — see `lib/admin/schedule`. */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdmin())) return new Response("forbidden", { status: 403 });
  return Response.json(readSchedule());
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
  const schedule = saveSchedule(raw);
  if (!schedule) {
    return Response.json(
      { ok: false, error: m.admin.cannotWriteSchedule },
      { status: 500 },
    );
  }
  return Response.json({ ok: true, schedule });
}
