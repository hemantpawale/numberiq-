import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getActiveDatayugeConfig, getActiveProviderLabel } from "@/lib/verification-service";
import { ROLE_PERMISSIONS } from "@/lib/rbac";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  const cfg = getActiveDatayugeConfig();
  return NextResponse.json({
    user,
    permissions: ROLE_PERMISSIONS[user.role] || [],
    mode: {
      demoMode: cfg.demoMode,
      isEnabled: cfg.isEnabled,
      apiVersion: cfg.apiVersion,
      providerName: cfg.providerName,
      label: getActiveProviderLabel(),
    },
  });
}
