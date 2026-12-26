import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";

const reconcileSchema = z.object({
  ledgerId: z.string().min(1),
  resolution: z.enum(["CHARGED", "UNCHARGED", "REFUNDED"]),
  confirmedChargePaise: z.number().int().min(0).max(1000000).optional().nullable(),
  note: z.string().max(400).optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = reconcileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid reconciliation payload" },
      { status: 400 }
    );
  }

  const db = getDb();
  const row = db
    .prepare("SELECT * FROM api_transaction_ledger WHERE id = ?")
    .get(parsed.data.ledgerId) as Record<string, unknown> | undefined;

  if (!row) {
    return NextResponse.json({ error: "Ledger transaction not found" }, { status: 404 });
  }

  const ts = nowIso();
  const nextStatus = parsed.data.resolution === "REFUNDED" ? "REFUNDED" : "RECONCILED";
  const chargedFlag = parsed.data.resolution === "CHARGED" ? 1 : 0;

  db.prepare(`
    UPDATE api_transaction_ledger
    SET billing_status = ?,
        provider_charged = ?,
        provider_charge_paise = ?,
        refund_status = CASE WHEN ? = 'REFUNDED' THEN 'REFUNDED' ELSE refund_status END,
        reconciled_at = ?,
        reconciled_by = ?,
        reconcile_note = ?
    WHERE id = ?
  `).run(
    nextStatus,
    chargedFlag,
    parsed.data.confirmedChargePaise ?? null,
    parsed.data.resolution,
    ts,
    auth.user.id,
    parsed.data.note || `Manually reconciled as ${parsed.data.resolution}`,
    parsed.data.ledgerId
  );

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "LEDGER_RECONCILED",
    resourceType: "API_TRANSACTION_LEDGER",
    resourceId: parsed.data.ledgerId,
    details: {
      previousBillingStatus: row.billing_status,
      resolution: parsed.data.resolution,
      confirmedChargePaise: parsed.data.confirmedChargePaise ?? null,
      note: parsed.data.note || null,
    },
  });

  return NextResponse.json({ ok: true, id: parsed.data.ledgerId, billingStatus: nextStatus });
}
