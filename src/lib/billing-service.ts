/**
 * Dynamic Billing, Separate Wallets, Append-Only Transaction Ledger
 * & Deduplicated Incident Notification Service.
 *
 * All currency amounts are stored and calculated in integer minor units (paise)
 * to completely eliminate floating-point rounding errors.
 */

import { createNotification, getDb, newId, nowIso } from "./db";
import type { BillingStatus } from "./response-normalizer";
import type { InternalErrorCode } from "./error-classifier";

export interface EndpointBillingConfig {
  id: string;
  providerName: string;
  apiService: string;
  displayName: string;
  billingMode: "FREE" | "PAID" | "VARIABLE";
  providerUnitCostPaise: number | null;
  customerUnitPricePaise: number;
  currency: string;
  chargeOnNegative: boolean;
  chargeOnFailure: boolean;
  trialCreditsNote: string | null;
  isPaused: boolean;
  dailySpendLimitPaise: number | null;
  lowBalanceAlertPaise: number | null;
  notes: string | null;
}

export function getEndpointBillingConfig(
  providerName: string,
  apiService?: string
): EndpointBillingConfig | null {
  const db = getDb();
  const svc = apiService || (providerName === "way2api" ? "operator-circle" : "operator-lookup");
  const row = db
    .prepare("SELECT * FROM api_billing_configs WHERE provider_name = ? AND api_service = ?")
    .get(providerName, svc) as Record<string, unknown> | undefined;
  if (!row) return null;

  return {
    id: String(row.id),
    providerName: String(row.provider_name),
    apiService: String(row.api_service),
    displayName: String(row.display_name),
    billingMode: (String(row.billing_mode || "VARIABLE") as "FREE" | "PAID" | "VARIABLE"),
    providerUnitCostPaise:
      row.provider_unit_cost_paise === null || row.provider_unit_cost_paise === undefined
        ? null
        : Number(row.provider_unit_cost_paise),
    customerUnitPricePaise: Number(row.customer_unit_price_paise || 0),
    currency: String(row.currency || "INR"),
    chargeOnNegative: Boolean(row.charge_on_negative),
    chargeOnFailure: Boolean(row.charge_on_failure),
    trialCreditsNote: (row.trial_credits_note as string) || null,
    isPaused: Boolean(row.is_paused),
    dailySpendLimitPaise:
      row.daily_spend_limit_paise === null || row.daily_spend_limit_paise === undefined
        ? null
        : Number(row.daily_spend_limit_paise),
    lowBalanceAlertPaise:
      row.low_balance_alert_paise === null || row.low_balance_alert_paise === undefined
        ? null
        : Number(row.low_balance_alert_paise),
    notes: (row.notes as string) || null,
  };
}

/**
 * Checks whether the agency's NumberIQ customer wallet has enough credits
 * (strictly separated from the Way2API provider wallet).
 * Only blocks requests when enforce_balance is explicitly turned ON.
 */
export function checkCustomerWalletCredits(
  agencyId: string | null,
  requiredPaise: number
): { allowed: boolean; balancePaise: number; enforced: boolean; reason?: string } {
  if (!agencyId || requiredPaise <= 0) {
    return { allowed: true, balancePaise: 0, enforced: false };
  }
  const db = getDb();
  const wallet = db
    .prepare("SELECT * FROM customer_wallets WHERE agency_id = ?")
    .get(agencyId) as Record<string, unknown> | undefined;

  if (!wallet || !wallet.enforce_balance) {
    return {
      allowed: true,
      balancePaise: Number(wallet?.balance_paise || 0),
      enforced: false,
    };
  }

  const balance = Number(wallet.balance_paise || 0);
  const creditLimit = Number(wallet.credit_limit_paise || 0);
  if (balance + creditLimit < requiredPaise) {
    return {
      allowed: false,
      balancePaise: balance,
      enforced: true,
      reason: `Agency customer wallet balance (${(balance / 100).toFixed(2)}) is below required charge (${(requiredPaise / 100).toFixed(2)}).`,
    };
  }
  return { allowed: true, balancePaise: balance, enforced: true };
}

/**
 * Atomically records a customer wallet debit/refund transaction (never affects provider wallet).
 */
export function recordCustomerWalletMovement(params: {
  agencyId: string;
  requestId?: string | null;
  txType: "DEBIT" | "REFUND" | "TOPUP" | "ADJUSTMENT";
  amountPaise: number;
  description: string;
  createdById?: string | null;
}): { ok: boolean; balanceAfterPaise: number } {
  const db = getDb();
  const ts = nowIso();
  const signedDelta =
    params.txType === "DEBIT" ? -Math.abs(params.amountPaise) : Math.abs(params.amountPaise);

  db.exec("BEGIN TRANSACTION;");
  try {
    db.prepare(`
      INSERT OR IGNORE INTO customer_wallets (id, agency_id, balance_paise, credit_limit_paise, currency, enforce_balance, updated_at, created_at)
      VALUES (?, ?, 0, 0, 'INR', 0, ?, ?)
    `).run(newId("cwallet"), params.agencyId, ts, ts);

    const wallet = db
      .prepare("SELECT id, balance_paise, currency FROM customer_wallets WHERE agency_id = ?")
      .get(params.agencyId) as { id: string; balance_paise: number; currency: string };

    const newBalance = Number(wallet.balance_paise) + signedDelta;

    db.prepare("UPDATE customer_wallets SET balance_paise = ?, updated_at = ? WHERE id = ?").run(
      newBalance,
      ts,
      wallet.id
    );

    db.prepare(`
      INSERT INTO customer_wallet_transactions (
        id, wallet_id, agency_id, request_id, tx_type, amount_paise, balance_after_paise,
        currency, description, created_by_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId("cwtx"),
      wallet.id,
      params.agencyId,
      params.requestId || null,
      params.txType,
      signedDelta,
      newBalance,
      wallet.currency || "INR",
      params.description,
      params.createdById || null,
      ts
    );

    db.exec("COMMIT;");
    return { ok: true, balanceAfterPaise: newBalance };
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }
}

export function getProviderWalletState(providerName: string) {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM provider_wallet_state WHERE provider_name = ?")
    .get(providerName) as Record<string, unknown> | undefined;
  if (!row) {
    return {
      providerName,
      balancePaise: null,
      currency: "INR",
      balanceSource: "UNAVAILABLE",
      trialStatus: "UNKNOWN",
      trialNote: null,
      lastSyncAt: null,
      lastSyncStatus: "UNAVAILABLE",
      lastSyncMessage: "No official wallet balance API documented.",
      lowBalanceThresholdPaise: null,
    };
  }
  return {
    providerName: String(row.provider_name),
    balancePaise:
      row.balance_paise === null || row.balance_paise === undefined
        ? null
        : Number(row.balance_paise),
    currency: String(row.currency || "INR"),
    balanceSource: String(row.balance_source || "UNAVAILABLE"),
    trialStatus: String(row.trial_status || "UNKNOWN"),
    trialNote: (row.trial_note as string) || null,
    lastSyncAt: (row.last_sync_at as string) || null,
    lastSyncStatus: String(row.last_sync_status || "UNAVAILABLE"),
    lastSyncMessage: (row.last_sync_message as string) || null,
    lowBalanceThresholdPaise:
      row.low_balance_threshold_paise === null || row.low_balance_threshold_paise === undefined
        ? null
        : Number(row.low_balance_threshold_paise),
  };
}

/**
 * Checks whether daily estimated/confirmed spend limit has been reached.
 */
export function checkDailySpendLimit(
  providerName: string,
  apiService: string
): { exceeded: boolean; reason?: string } {
  const billingCfg = getEndpointBillingConfig(providerName, apiService);
  if (!billingCfg || !billingCfg.dailySpendLimitPaise || billingCfg.dailySpendLimitPaise <= 0) {
    return { exceeded: false };
  }
  const db = getDb();
  const todayPrefix = nowIso().slice(0, 10);
  const row = db
    .prepare(`
      SELECT COALESCE(SUM(COALESCE(provider_charge_paise, estimated_cost_paise, 0)), 0) as total_paise
      FROM api_transaction_ledger
      WHERE provider_name = ? AND api_service = ? AND lookup_mode = 'LIVE'
        AND billing_status IN ('CHARGED', 'RECONCILED') AND created_at LIKE ?
    `)
    .get(providerName, apiService, `${todayPrefix}%`) as { total_paise: number };

  if (Number(row.total_paise) >= billingCfg.dailySpendLimitPaise) {
    return {
      exceeded: true,
      reason: `Daily spending limit reached for ${billingCfg.displayName} (₹${(row.total_paise / 100).toFixed(2)} / ₹${(billingCfg.dailySpendLimitPaise / 100).toFixed(2)}).`,
    };
  }
  return { exceeded: false };
}

/**
 * Inserts an entry into the permanent append-only API transaction ledger.
 * Uses integer paise and never assumes a charge amount when the provider omits it.
 */
export function recordLedgerEntry(params: {
  requestId: string;
  requestRef?: string | null;
  idempotencyKey?: string | null;
  userId?: string | null;
  agencyId?: string | null;
  providerName: string;
  apiService: string;
  lookupMode: "DEMO" | "LIVE";
  requestStatus: string;
  internalErrorCode?: InternalErrorCode | string | null;
  providerMessageCode?: string | null;
  providerOrderId?: string | null;
  httpStatus?: number | null;
  providerCharged: boolean | null;
  actualChargePaise?: number | null;
  estimatedCostPaise?: number | null;
  customerChargePaise?: number;
  currency?: string;
  billingStatus: BillingStatus;
  userMessage?: string | null;
  adminMessage?: string | null;
  durationMs?: number;
  isCached?: boolean;
}) {
  try {
    const db = getDb();
    const ts = nowIso();
    db.prepare(`
      INSERT INTO api_transaction_ledger (
        id, request_id, request_ref, idempotency_key, user_id, agency_id,
        provider_name, api_service, lookup_mode, request_status,
        internal_error_code, provider_message_code, provider_order_id, http_status,
        provider_charged, provider_charge_paise, estimated_cost_paise, customer_charge_paise,
        currency, billing_status, refund_status, user_message, admin_message,
        duration_ms, is_cached, created_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NONE', ?, ?, ?, ?, ?, ?)
    `).run(
      newId("led"),
      params.requestId,
      params.requestRef || null,
      params.idempotencyKey || null,
      params.userId || null,
      params.agencyId || null,
      params.providerName,
      params.apiService,
      params.lookupMode,
      params.requestStatus,
      params.internalErrorCode || null,
      params.providerMessageCode || null,
      params.providerOrderId || null,
      params.httpStatus ?? null,
      params.providerCharged === null ? null : params.providerCharged ? 1 : 0,
      params.actualChargePaise ?? null,
      params.estimatedCostPaise ?? null,
      params.customerChargePaise ?? 0,
      params.currency || "INR",
      params.billingStatus,
      params.userMessage || null,
      params.adminMessage || null,
      params.durationMs ?? 0,
      params.isCached ? 1 : 0,
      ts,
      params.billingStatus === "PENDING" ? null : ts
    );
  } catch (err) {
    console.error("[ledger_insert_error]", err);
  }
}

/**
 * Emits a deduplicated alert notification with configurable cooldown window
 * so ongoing incidents (like low provider balance) do not spam admins.
 */
export function emitIncidentAlert(params: {
  incidentKey: string;
  category: string;
  severity: "INFO" | "WARNING" | "ERROR" | "CRITICAL";
  title: string;
  message: string;
  cooldownMinutes?: number;
  linkUrl?: string;
}) {
  try {
    const db = getDb();
    const ts = nowIso();
    const cooldown = params.cooldownMinutes ?? 30;
    const existing = db
      .prepare("SELECT * FROM notification_incidents WHERE incident_key = ?")
      .get(params.incidentKey) as
      | { id: string; last_notified_at: string; occurrence_count: number; is_resolved: number }
      | undefined;

    if (existing) {
      const elapsedMin = (Date.now() - new Date(existing.last_notified_at).getTime()) / 60_000;
      const shouldNotify = Boolean(existing.is_resolved) || elapsedMin >= cooldown;

      db.prepare(`
        UPDATE notification_incidents
        SET occurrence_count = occurrence_count + 1,
            last_message = ?,
            severity = ?,
            is_resolved = 0,
            resolved_at = NULL,
            last_notified_at = CASE WHEN ? = 1 THEN ? ELSE last_notified_at END
        WHERE id = ?
      `).run(params.message, params.severity, shouldNotify ? 1 : 0, ts, existing.id);

      if (!shouldNotify) return false;
    } else {
      db.prepare(`
        INSERT INTO notification_incidents (
          id, incident_key, category, severity, last_notified_at, occurrence_count,
          cooldown_minutes, is_resolved, last_message
        ) VALUES (?, ?, ?, ?, ?, 1, ?, 0, ?)
      `).run(newId("inc"), params.incidentKey, params.category, params.severity, ts, cooldown, params.message);
    }

    // Notify Super Admins only for provider-level incidents
    const admins = db
      .prepare("SELECT id, agency_id FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'")
      .all() as { id: string; agency_id: string | null }[];

    const nType =
      params.severity === "CRITICAL" || params.severity === "ERROR"
        ? "ERROR"
        : params.severity === "WARNING"
          ? "WARNING"
          : "INFO";

    for (const admin of admins) {
      createNotification({
        userId: admin.id,
        agencyId: admin.agency_id,
        type: nType,
        category: params.category,
        title: params.title,
        message: params.message,
        linkUrl: params.linkUrl || "/admin/api-control",
      });
    }
    return true;
  } catch (err) {
    console.error("[incident_alert_error]", err);
    return false;
  }
}

export function resolveIncident(incidentKey: string, recoveryTitle?: string, recoveryMessage?: string) {
  try {
    const db = getDb();
    const existing = db
      .prepare("SELECT id, is_resolved FROM notification_incidents WHERE incident_key = ?")
      .get(incidentKey) as { id: string; is_resolved: number } | undefined;
    if (!existing || existing.is_resolved) return;

    const ts = nowIso();
    db.prepare(
      "UPDATE notification_incidents SET is_resolved = 1, resolved_at = ? WHERE id = ?"
    ).run(ts, existing.id);

    if (recoveryTitle && recoveryMessage) {
      const admins = db
        .prepare("SELECT id, agency_id FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'")
        .all() as { id: string; agency_id: string | null }[];
      for (const admin of admins) {
        createNotification({
          userId: admin.id,
          agencyId: admin.agency_id,
          type: "SUCCESS",
          category: "SERVICE_RECOVERY",
          title: recoveryTitle,
          message: recoveryMessage,
          linkUrl: "/admin/api-control",
        });
      }
    }
  } catch (err) {
    console.error("[incident_resolve_error]", err);
  }
}
