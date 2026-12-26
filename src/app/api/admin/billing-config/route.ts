import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";
import { recordCustomerWalletMovement } from "@/lib/billing-service";

const billingUpdateSchema = z.object({
  action: z.enum(["update_endpoint", "update_provider_wallet", "topup_customer_wallet", "toggle_customer_enforce"]),
  // Endpoint billing fields
  id: z.string().optional(),
  billingMode: z.enum(["FREE", "PAID", "VARIABLE"]).optional(),
  providerUnitCostPaise: z.number().int().min(0).max(1000000).nullable().optional(),
  customerUnitPricePaise: z.number().int().min(0).max(1000000).optional(),
  chargeOnNegative: z.boolean().optional(),
  chargeOnFailure: z.boolean().optional(),
  isPaused: z.boolean().optional(),
  dailySpendLimitPaise: z.number().int().min(0).max(100000000).nullable().optional(),
  lowBalanceAlertPaise: z.number().int().min(0).max(100000000).nullable().optional(),
  notes: z.string().max(500).optional().nullable(),
  // Provider wallet fields (explicitly labeled MANUAL — never fakes PROVIDER_API)
  providerName: z.enum(["way2api", "datayuge"]).optional(),
  balancePaise: z.number().int().min(0).max(1000000000).nullable().optional(),
  trialStatus: z.enum(["UNKNOWN", "ACTIVE", "EXHAUSTED", "UNAVAILABLE"]).optional(),
  trialNote: z.string().max(400).optional().nullable(),
  // Customer wallet fields
  agencyId: z.string().optional(),
  amountPaise: z.number().int().min(1).max(1000000000).optional(),
  enforceBalance: z.boolean().optional(),
  creditLimitPaise: z.number().int().min(0).max(1000000000).optional(),
  description: z.string().max(300).optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = billingUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid billing config payload" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = getDb();
  const ts = nowIso();

  if (d.action === "update_endpoint" && d.id) {
    db.prepare(`
      UPDATE api_billing_configs
      SET billing_mode = COALESCE(?, billing_mode),
          provider_unit_cost_paise = ?,
          customer_unit_price_paise = COALESCE(?, customer_unit_price_paise),
          charge_on_negative = COALESCE(?, charge_on_negative),
          charge_on_failure = COALESCE(?, charge_on_failure),
          is_paused = COALESCE(?, is_paused),
          daily_spend_limit_paise = ?,
          low_balance_alert_paise = ?,
          notes = COALESCE(?, notes),
          updated_by_user_id = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      d.billingMode ?? null,
      d.providerUnitCostPaise === undefined ? null : d.providerUnitCostPaise,
      d.customerUnitPricePaise ?? null,
      d.chargeOnNegative === undefined ? null : d.chargeOnNegative ? 1 : 0,
      d.chargeOnFailure === undefined ? null : d.chargeOnFailure ? 1 : 0,
      d.isPaused === undefined ? null : d.isPaused ? 1 : 0,
      d.dailySpendLimitPaise === undefined ? null : d.dailySpendLimitPaise,
      d.lowBalanceAlertPaise === undefined ? null : d.lowBalanceAlertPaise,
      d.notes ?? null,
      auth.user.id,
      ts,
      d.id
    );

    writeAuditLog({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      action: "BILLING_CONFIG_UPDATED",
      resourceType: "API_BILLING_CONFIG",
      resourceId: d.id,
      details: { billingMode: d.billingMode, isPaused: d.isPaused, providerUnitCostPaise: d.providerUnitCostPaise },
    });

    return NextResponse.json({ ok: true });
  }

  if (d.action === "update_provider_wallet" && d.providerName) {
    const source = d.balancePaise === null || d.balancePaise === undefined ? "UNAVAILABLE" : "MANUAL";
    db.prepare(`
      UPDATE provider_wallet_state
      SET balance_paise = ?,
          balance_source = ?,
          trial_status = COALESCE(?, trial_status),
          trial_note = COALESCE(?, trial_note),
          last_sync_at = ?,
          last_sync_status = ?,
          last_sync_message = ?,
          updated_at = ?
      WHERE provider_name = ?
    `).run(
      d.balancePaise ?? null,
      source,
      d.trialStatus ?? null,
      d.trialNote ?? null,
      ts,
      source === "MANUAL" ? "MANUAL_ENTRY" : "UNAVAILABLE",
      source === "MANUAL"
        ? "Manually entered by Super Admin (provider exposes no official balance API)."
        : "No official wallet balance API documented.",
      ts,
      d.providerName
    );

    writeAuditLog({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      action: "PROVIDER_WALLET_UPDATED",
      resourceType: "PROVIDER_WALLET",
      resourceId: d.providerName,
      details: { balanceSource: source, trialStatus: d.trialStatus },
    });

    return NextResponse.json({ ok: true });
  }

  if (d.action === "topup_customer_wallet" && d.agencyId && d.amountPaise) {
    const res = recordCustomerWalletMovement({
      agencyId: d.agencyId,
      txType: "TOPUP",
      amountPaise: d.amountPaise,
      description: d.description || "Manual admin credit top-up",
      createdById: auth.user.id,
    });
    writeAuditLog({
      userId: auth.user.id,
      agencyId: d.agencyId,
      action: "CUSTOMER_WALLET_TOPUP",
      resourceType: "CUSTOMER_WALLET",
      resourceId: d.agencyId,
      details: { amountPaise: d.amountPaise, balanceAfterPaise: res.balanceAfterPaise },
    });
    return NextResponse.json({ ok: true, balanceAfterPaise: res.balanceAfterPaise });
  }

  if (d.action === "toggle_customer_enforce" && d.agencyId) {
    db.prepare(`
      UPDATE customer_wallets
      SET enforce_balance = COALESCE(?, enforce_balance),
          credit_limit_paise = COALESCE(?, credit_limit_paise),
          updated_at = ?
      WHERE agency_id = ?
    `).run(
      d.enforceBalance === undefined ? null : d.enforceBalance ? 1 : 0,
      d.creditLimitPaise ?? null,
      ts,
      d.agencyId
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unsupported billing action or missing parameters" }, { status: 400 });
}
