import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, nowIso, writeAuditLog } from "@/lib/db";
import { verifyPassword } from "@/lib/crypto";
import { createSession, setSessionCookie } from "@/lib/auth";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  rememberMe: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credentials format" },
        { status: 400 }
      );
    }

    const db = getDb();
    const email = parsed.data.email.trim().toLowerCase();
    const user = db
      .prepare(`
        SELECT u.*, a.name as agency_name
        FROM users u
        LEFT JOIN agencies a ON a.id = u.agency_id
        WHERE u.email = ?
      `)
      .get(email) as Record<string, unknown> | undefined;

    if (!user) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    // Check account lockout
    if (user.locked_until && new Date(String(user.locked_until)).getTime() > Date.now()) {
      const waitMin = Math.ceil(
        (new Date(String(user.locked_until)).getTime() - Date.now()) / 60000
      );
      return NextResponse.json(
        { error: `Account temporarily locked. Try again in ${waitMin} minute(s).` },
        { status: 423 }
      );
    }

    if (user.status !== "ACTIVE") {
      return NextResponse.json(
        { error: `Account is ${String(user.status).toLowerCase()}. Contact your administrator.` },
        { status: 403 }
      );
    }

    const valid = await verifyPassword(parsed.data.password, String(user.password_hash));
    const ipAddress = req.headers.get("x-forwarded-for") || "local";
    const userAgent = req.headers.get("user-agent") || "unknown";

    if (!valid) {
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      const shouldLock = attempts >= 5;
      const lockedUntil = shouldLock
        ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
        : null;

      db.prepare(`
        UPDATE users
        SET failed_login_attempts = ?, locked_until = ?, updated_at = ?
        WHERE id = ?
      `).run(attempts, lockedUntil, nowIso(), String(user.id));

      writeAuditLog({
        userId: String(user.id),
        agencyId: (user.agency_id as string) || null,
        action: shouldLock ? "AUTH_LOCKOUT" : "AUTH_LOGIN_FAILED",
        resourceType: "USER",
        resourceId: String(user.id),
        details: { attempts },
        ipAddress,
        userAgent,
      });

      return NextResponse.json(
        {
          error: shouldLock
            ? "Too many failed attempts. Account locked for 15 minutes."
            : "Invalid email or password",
        },
        { status: 401 }
      );
    }

    // Reset failures & record login
    db.prepare(`
      UPDATE users
      SET failed_login_attempts = 0, locked_until = NULL, last_login_at = ?, last_login_ip = ?, updated_at = ?
      WHERE id = ?
    `).run(nowIso(), ipAddress, nowIso(), String(user.id));

    const { token, expiresAt } = await createSession({
      userId: String(user.id),
      rememberMe: parsed.data.rememberMe,
      userAgent,
      ipAddress,
    });
    await setSessionCookie(token, expiresAt);

    writeAuditLog({
      userId: String(user.id),
      agencyId: (user.agency_id as string) || null,
      action: "AUTH_LOGIN_SUCCESS",
      resourceType: "USER",
      resourceId: String(user.id),
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      user: {
        id: String(user.id),
        email: String(user.email),
        fullName: String(user.full_name),
        phone: (user.phone as string) || null,
        role: String(user.role),
        agencyId: (user.agency_id as string) || null,
        agencyName: (user.agency_name as string) || null,
        status: String(user.status),
      },
    });
  } catch (err) {
    console.error("[login_error]", err);
    return NextResponse.json({ error: "Login failed. Please try again." }, { status: 500 });
  }
}
