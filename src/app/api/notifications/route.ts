import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.NOTIFICATIONS_VIEW);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db
    .prepare(`
      SELECT * FROM notifications
      WHERE user_id = ? OR user_id IS NULL
      ORDER BY created_at DESC
      LIMIT 50
    `)
    .all(auth.user.id);

  const unreadCount = (
    db
      .prepare(`
        SELECT COUNT(*) as c FROM notifications
        WHERE (user_id = ? OR user_id IS NULL) AND is_read = 0
      `)
      .get(auth.user.id) as { c: number }
  ).c;

  return NextResponse.json({ notifications: rows, unreadCount });
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.NOTIFICATIONS_VIEW);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const db = getDb();

  if (body.action === "MARK_ALL_READ") {
    db.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ? OR user_id IS NULL").run(auth.user.id);
    return NextResponse.json({ ok: true });
  }

  if (body.id) {
    db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND (user_id = ? OR user_id IS NULL)").run(
      String(body.id),
      auth.user.id
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Invalid request" }, { status: 400 });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.NOTIFICATIONS_VIEW);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const db = getDb();

  if (id) {
    db.prepare("DELETE FROM notifications WHERE id = ? AND user_id = ?").run(id, auth.user.id);
  } else {
    db.prepare("DELETE FROM notifications WHERE user_id = ? AND is_read = 1").run(auth.user.id);
  }
  return NextResponse.json({ ok: true });
}
