import { refreshStatus, requestRefresh } from "@/lib/admin/refresh";
import { isAdmin } from "@/lib/auth/admin";
import { getMessages } from "@/lib/i18n/server";

/**
 * Admin endpoint behind the "更新卡牌数据" button.
 *
 * GET  → current refresh status (for polling)
 * POST → request a refresh
 */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdmin())) return new Response("forbidden", { status: 403 });
  return Response.json(refreshStatus());
}

export async function POST(req: Request) {
  const m = await getMessages();
  if (!(await isAdmin())) return new Response("forbidden", { status: 403 });

  // No body = full refresh.
  const body = (await req.json().catch(() => null)) as {
    stages?: unknown;
  } | null;
  const asked = requestRefresh(body?.stages);
  if (!asked.ok) {
    return Response.json(
      { ok: false, error: m.admin[asked.reason] },
      { status: asked.reason === "refreshInProgress" ? 409 : 500 },
    );
  }
  return Response.json(asked);
}
