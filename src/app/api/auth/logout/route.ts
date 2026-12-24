import { NextResponse } from "next/server";
import { getSessionUser, revokeCurrentSession } from "@/lib/auth";
import { writeAuditLog } from "@/lib/db";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user) {
    writeAuditLog({
      userId: user.id,
      agencyId: user.agencyId,
      action: "AUTH_LOGOUT",
      resourceType: "USER",
      resourceId: user.id,
      ipAddress: req.headers.get("x-forwarded-for") || "local",
    });
  }
  await revokeCurrentSession();
  return NextResponse.json({ ok: true });
}
