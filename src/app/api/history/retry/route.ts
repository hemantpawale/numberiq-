import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb, newId, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import { normalizeIndianMobile } from "@/lib/phone";
import { executeOperatorLookup } from "@/lib/datayuge";
import { executeWay2ApiLookup } from "@/lib/way2api";
import { getActiveDatayugeConfig } from "@/lib/verification-service";

export async function POST() {
  const auth = await requireApiAuth(PERMISSIONS.LOOKUP_SINGLE);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const scopeAll = isSuperAdmin(auth.user.role);

  // Strictly select ONLY FAILED requests visible to this user
  const failedRows = (
    scopeAll
      ? db
          .prepare(`
            SELECT id, request_ref, agency_id, user_id, original_input, normalized_number
            FROM verification_requests
            WHERE status = 'FAILED'
            ORDER BY created_at ASC
          `)
          .all()
      : db
          .prepare(`
            SELECT id, request_ref, agency_id, user_id, original_input, normalized_number
            FROM verification_requests
            WHERE status = 'FAILED' AND user_id = ?
            ORDER BY created_at ASC
          `)
          .all(auth.user.id)
  ) as Record<string, unknown>[];

  if (failedRows.length === 0) {
    return NextResponse.json(
      { ok: false, error: "No failed records available to retry." },
      { status: 400 }
    );
  }

  const cfg = getActiveDatayugeConfig();
  const ts = nowIso();
  const lockStmt = db.prepare(
    "UPDATE verification_requests SET status = 'RETRYING' WHERE id = ? AND status = 'FAILED'"
  );

  let succeededCount = 0;
  let failedAgainCount = 0;

  for (const row of failedRows) {
    const reqId = String(row.id);
    const lock = lockStmt.run(reqId);
    if (lock.changes === 0) continue;

    const norm = normalizeIndianMobile(
      String(row.normalized_number || row.original_input || "")
    );
    if (!norm.isValid || !norm.normalized) {
      db.prepare(
        "UPDATE verification_requests SET status = 'INVALID', error_reason = ? WHERE id = ?"
      ).run(norm.error || "Invalid Indian mobile number", reqId);
      failedAgainCount += 1;
      continue;
    }

    const exec =
      cfg.providerName === "way2api"
        ? await executeWay2ApiLookup(norm.normalized, {
            providerName: "way2api",
            baseUrl: cfg.baseUrl,
            apiPath: cfg.apiPath || "/api/v1/operator-circle/check",
            apiKey: cfg.apiKey,
            httpMethod: "POST",
            timeoutMs: cfg.timeoutMs,
            maxConcurrency: cfg.maxConcurrency,
            rateLimitPerMinute: cfg.rateLimitPerMinute,
            retryLimit: cfg.retryLimit,
            demoMode: cfg.demoMode,
            isEnabled: cfg.isEnabled,
          })
        : {
            ...(await executeOperatorLookup(norm.normalized, cfg)),
            numberType: "Not Available",
            orderId: null as string | null,
            charged: null as boolean | null,
          };

    const finalStatus = exec.success ? "SUCCESS" : "FAILED";
    const freshUntil = exec.success
      ? new Date(Date.now() + cfg.cacheDurationHours * 3600 * 1000).toISOString()
      : null;

    // Update the SAME verification_requests row in-place (zero duplicates)
    db.prepare(`
      UPDATE verification_requests
      SET status = ?, lookup_mode = ?, provider_name = ?, api_version = ?,
          processing_ms = ?, error_reason = ?, is_cached = 0
      WHERE id = ?
    `).run(
      finalStatus,
      exec.lookupMode,
      exec.providerName,
      exec.apiVersion,
      exec.durationMs,
      exec.success ? null : exec.errorMessage,
      reqId
    );

    const existingRes = db
      .prepare("SELECT id FROM verification_results WHERE request_id = ?")
      .get(reqId) as { id: string } | undefined;

    if (existingRes) {
      db.prepare(`
        UPDATE verification_results
        SET raw_operator = ?, normalized_operator = ?, telecom_circle = ?,
            number_type = ?, mnp_status = ?, status = ?, lookup_mode = ?,
            provider_name = ?, api_version = ?, raw_response_json = ?,
            error_reason = ?, is_cached = 0, fresh_until = ?, processing_ms = ?,
            verified_at = ?, provider_order_id = ?
        WHERE id = ?
      `).run(
        exec.rawOperator,
        exec.normalizedOperator,
        exec.telecomCircle,
        exec.numberType || "Not Available",
        exec.mnpStatus,
        finalStatus,
        exec.lookupMode,
        exec.providerName,
        exec.apiVersion,
        exec.rawResponse ? JSON.stringify(exec.rawResponse) : null,
        exec.success ? null : exec.errorMessage,
        freshUntil,
        exec.durationMs,
        nowIso(),
        exec.orderId || null,
        existingRes.id
      );
    } else {
      db.prepare(`
        INSERT INTO verification_results (
          id, request_id, agency_id, normalized_number, original_number, raw_operator,
          normalized_operator, telecom_circle, mnp_status, country, format_valid, status,
          lookup_mode, provider_name, api_version, raw_response_json, error_reason,
          is_cached, fresh_until, processing_ms, verified_at, number_type, provider_order_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'India (+91)', 1, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
      `).run(
        newId("res"),
        reqId,
        (row.agency_id as string) || null,
        norm.normalized,
        String(row.original_input || norm.normalized),
        exec.rawOperator,
        exec.normalizedOperator,
        exec.telecomCircle,
        exec.mnpStatus,
        finalStatus,
        exec.lookupMode,
        exec.providerName,
        exec.apiVersion,
        exec.rawResponse ? JSON.stringify(exec.rawResponse) : null,
        exec.success ? null : exec.errorMessage,
        freshUntil,
        exec.durationMs,
        nowIso(),
        exec.numberType || "Not Available",
        exec.orderId || null
      );
    }

    db.prepare(`
      INSERT INTO api_usage_logs (
        id, agency_id, user_id, request_ref, provider_name, api_version,
        lookup_mode, http_status, duration_ms, success, is_cached, is_duplicate_saved,
        billable_estimate, estimated_cost, error_code, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)
    `).run(
      newId("usg"),
      (row.agency_id as string) || null,
      auth.user.id,
      String(row.request_ref || ""),
      exec.providerName,
      exec.apiVersion,
      exec.lookupMode,
      exec.httpStatus,
      exec.durationMs,
      exec.success ? 1 : 0,
      exec.lookupMode === "LIVE" ? 1 : 0,
      exec.lookupMode === "LIVE" ? cfg.estimatedCostPerReq : 0,
      exec.errorCode,
      exec.errorMessage,
      ts
    );

    if (exec.success) succeededCount += 1;
    else failedAgainCount += 1;
  }

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "HISTORY_RETRY_ALL_FAILED",
    resourceType: "VERIFICATION",
    details: { totalRetried: succeededCount + failedAgainCount, succeededCount, failedAgainCount },
  });

  return NextResponse.json({
    ok: true,
    totalRetried: succeededCount + failedAgainCount,
    succeededCount,
    failedAgainCount,
  });
}
