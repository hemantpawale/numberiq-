import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { PERMISSIONS, hasPermission } from "@/lib/rbac";
import { performSingleVerification } from "@/lib/verification-service";
import { writeAuditLog } from "@/lib/db";

const lookupSchema = z.object({
  mobileNumber: z.string().min(1, "Enter a mobile number"),
  forceRefresh: z.boolean().optional(),
  saveToContacts: z.boolean().optional(),
  customerName: z.string().max(120).optional(),
  customerRef: z.string().max(80).optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.LOOKUP_SINGLE);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const parsed = lookupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request payload" },
        { status: 400 }
      );
    }

    const canViewRaw = hasPermission(auth.user.role, PERMISSIONS.LOOKUP_RAW_VIEW);
    const result = await performSingleVerification({
      rawInput: parsed.data.mobileNumber,
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      customerName: parsed.data.customerName || null,
      customerRef: parsed.data.customerRef || null,
      forceRefresh: parsed.data.forceRefresh,
      saveToContacts: parsed.data.saveToContacts,
      includeRawResponse: canViewRaw,
    });

    writeAuditLog({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      action: "SINGLE_LOOKUP",
      resourceType: "VERIFICATION",
      resourceId: result.requestId,
      details: {
        requestRef: result.requestRef,
        status: result.status,
        mode: result.lookupMode,
        cached: result.isCached,
      },
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error("[single_lookup_error]", err);
    return NextResponse.json(
      { error: "Failed to process mobile number lookup" },
      { status: 500 }
    );
  }
}
