import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso, writeAuditLog } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/crypto";

const profileSchema = z.object({
  fullName: z.string().min(2).max(100),
  phone: z.string().max(30).optional().nullable(),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const db = getDb();
  const sessions = db
    .prepare("SELECT id, user_agent, ip_address, last_active_at, expires_at, created_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10")
    .all(auth.user.id);

  return NextResponse.json({ user: auth.user, sessions });
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const db = getDb();
  const ts = nowIso();

  if (body.action === "CHANGE_PASSWORD") {
    const parsed = passwordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid password" }, { status: 400 });
    }
    const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(auth.user.id) as { password_hash: string };
    const valid = await verifyPassword(parsed.data.currentPassword, row.password_hash);
    if (!valid) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
    }
    const nextHash = await hashPassword(parsed.data.newPassword);
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(nextHash, ts, auth.user.id);
    writeAuditLog({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      action: "AUTH_PASSWORD_CHANGED",
      resourceType: "USER",
      resourceId: auth.user.id,
    });
    return NextResponse.json({ ok: true, message: "Password updated successfully" });
  }

  if (body.action === "LOGOUT_ALL_DEVICES") {
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(auth.user.id);
    return NextResponse.json({ ok: true, message: "All sessions revoked" });
  }

  const parsed = profileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid profile" }, { status: 400 });
  }
  db.prepare("UPDATE users SET full_name = ?, phone = ?, updated_at = ? WHERE id = ?").run(
    parsed.data.fullName.trim(),
    parsed.data.phone || null,
    ts,
    auth.user.id
  );
  return NextResponse.json({ ok: true, message: "Profile updated" });
}
