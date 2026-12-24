import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, newId, nowIso, writeAuditLog } from "@/lib/db";
import { hashPassword } from "@/lib/crypto";
import { createSession, setSessionCookie } from "@/lib/auth";

const registerSchema = z.object({
  fullName: z.string().min(2, "Full name is required").max(100),
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  phone: z.string().optional(),
  agencyName: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid registration data" },
        { status: 400 }
      );
    }

    const db = getDb();
    const email = parsed.data.email.trim().toLowerCase();
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      return NextResponse.json({ error: "An account with this email already exists" }, { status: 409 });
    }

    const ts = nowIso();
    let agencyId: string | null = null;
    if (parsed.data.agencyName && parsed.data.agencyName.trim().length > 1) {
      agencyId = newId("agy");
      const code = `AGY-${Date.now().toString(36).toUpperCase().slice(-5)}`;
      db.prepare(`
        INSERT INTO agencies (id, name, code, contact_email, status, daily_request_limit, monthly_request_limit, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'ACTIVE', 2000, 50000, ?, ?)
      `).run(agencyId, parsed.data.agencyName.trim(), code, email, ts, ts);
    } else {
      const def = db.prepare("SELECT id FROM agencies ORDER BY created_at ASC LIMIT 1").get() as { id: string } | undefined;
      agencyId = def?.id || null;
    }

    const userId = newId("usr");
    const passwordHash = await hashPassword(parsed.data.password);
    const role = parsed.data.agencyName ? "AGENCY_ADMIN" : "EMPLOYEE";

    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, phone, role, agency_id, status, email_verified, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?)
    `).run(userId, email, passwordHash, parsed.data.fullName.trim(), parsed.data.phone || null, role, agencyId, ts, ts);

    const { token, expiresAt } = await createSession({
      userId,
      rememberMe: true,
      userAgent: req.headers.get("user-agent") || "unknown",
      ipAddress: req.headers.get("x-forwarded-for") || "local",
    });
    await setSessionCookie(token, expiresAt);

    writeAuditLog({
      userId,
      agencyId,
      action: "AUTH_REGISTER",
      resourceType: "USER",
      resourceId: userId,
    });

    return NextResponse.json(
      {
        user: {
          id: userId,
          email,
          fullName: parsed.data.fullName.trim(),
          role,
          agencyId,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[register_error]", err);
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
