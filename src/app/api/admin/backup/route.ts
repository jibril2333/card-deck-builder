import { backupView, saveBackup } from "@/lib/admin/settings";
import { isAdmin } from "@/lib/auth/admin";
import { readBackupStatus } from "@/lib/backup-store";
import { getMessages } from "@/lib/i18n/server";

/**
 * Backup settings: the off-site replica's bucket and key pair.
 *
 * The app only writes `data.nosync/backup.json`; scripts/backup-daemon.ts
 * notices, regenerates litestream.yml and restarts replication.
 *
 * GET also reports what the daemon last wrote about itself, so the panel can
 * show whether replication is actually running rather than only what was
 * typed into it.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdmin())) return new Response("forbidden", { status: 403 });
  return Response.json({ config: backupView(), status: readBackupStatus() });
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
  const saved = saveBackup(raw);
  if (!saved.ok) {
    return Response.json(
      { ok: false, error: m.admin[saved.reason] },
      { status: 500 },
    );
  }
  return Response.json(saved);
}
