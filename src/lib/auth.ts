import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb, newId, nowIso } from "./db";
import { generateSessionToken, hashToken } from "./crypto";
import { hasPermission, type PermissionKey, type RoleName } from "./rbac";

export const SESSION_COOKIE_NAME = "numberiq_session";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: RoleName;
  agencyId: string | null;
  agencyName: string | null;
  status: string;
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
}

interface RawSessionRow {
  session_id: string;
  expires_at: string;
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: RoleName;
  agency_id: string | null;
  agency_name: string | null;
  status: string;
  two_factor_enabled: number;
  last_login_at: string | null;
}

export async function createSession(params: {
  userId: string;
  rememberMe?: boolean;
  userAgent?: string | null;
  ipAddress?: string | null;
}): Promise<{ token: string; expiresAt: Date }> {
  const db = getDb();
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const days = params.rememberMe ? 30 : 2;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const ts = nowIso();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, remember_me, expires_at, last_active_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newId("ses"),
    params.userId,
    tokenHash,
    params.userAgent || null,
    params.ipAddress || null,
    params.rememberMe ? 1 : 0,
    expiresAt.toISOString(),
    ts,
    ts
  );

  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE_NAME);
}

export async function getSessionUser(): Promise<AuthUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const db = getDb();
  const tokenHash = hashToken(token);
  const row = db
    .prepare(`
      SELECT
        s.id as session_id,
        s.expires_at,
        u.id,
        u.email,
        u.full_name,
        u.phone,
        u.role,
        u.agency_id,
        a.name as agency_name,
        u.status,
        u.two_factor_enabled,
        u.last_login_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      LEFT JOIN agencies a ON a.id = u.agency_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as RawSessionRow | undefined;

  if (!row) return null;

  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(row.session_id);
    return null;
  }

  if (row.status !== "ACTIVE") {
    return null;
  }

  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    role: row.role,
    agencyId: row.agency_id,
    agencyName: row.agency_name,
    status: row.status,
    twoFactorEnabled: Boolean(row.two_factor_enabled),
    lastLoginAt: row.last_login_at,
  };
}

export async function requireApiAuth(permission?: PermissionKey): Promise<
  | { ok: true; user: AuthUser }
  | { ok: false; response: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required. Please sign in." },
        { status: 401 }
      ),
    };
  }
  if (permission && !hasPermission(user.role, permission)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "You do not have permission to perform this action." },
        { status: 403 }
      ),
    };
  }
  return { ok: true, user };
}

export async function revokeCurrentSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const db = getDb();
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
  }
  await clearSessionCookie();
}
