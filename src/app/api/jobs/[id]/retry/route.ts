import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { createNotification, getDb, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import { performSingleVerification } from "@/lib/verification-service";
import { getJobProgress, recalcJobCounters } from "@/lib/job-runner";

const retrySchema = z.object({
  mode: z.enum(["single", "selected", "all"]),
  itemId: z.string().optional(),
  itemIds: z.array(z.string()).optional(),
});

async function executeSingleItemRetry(params: {
  jobId: string;
  item: Record<string, unknown>;
  userId: string;
  agencyId: string | null;
}) {
  const db = getDb();
  const itemId = String(params.item.id);
  const ts = nowIso();

  const result = await performSingleVerification({
    rawInput: String(params.item.original_number),
    userId: params.userId,
    agencyId: params.agencyId,
    jobId: params.jobId,
    customerRef: (params.item.customer_ref as string) || null,
    customerName: (params.item.customer_name as string) || null,
    forceRefresh: true,
  });

  const finalStatus = result.status === "CACHED" ? "SUCCESS" : result.status;
  const succeeded = finalStatus === "SUCCESS";

  db.prepare(`
    UPDATE verification_job_items
    SET status = ?,
        is_cached = ?,
        raw_operator = ?,
        normalized_operator = ?,
        telecom_circle = ?,
        number_type = ?,
        mnp_status = ?,
        provider_name = ?,
        lookup_mode = ?,
        error_reason = ?,
        retry_status = ?,
        attempts = attempts + 1,
        processing_ms = ?,
        verified_at = ?,
        updated_at = ?
    WHERE id = ? AND job_id = ?
  `).run(
    finalStatus,
    result.isCached ? 1 : 0,
    result.rawOperator,
    result.normalizedOperator,
    result.telecomCircle,
    result.numberType || "Not Available",
    result.mnpStatus,
    result.providerName,
    result.lookupMode,
    succeeded ? null : result.errorMessage,
    succeeded ? "SUCCEEDED" : "FAILED",
    result.processingMs,
    result.verifiedAt,
    ts,
    itemId,
    params.jobId
  );

  return { succeeded, result, finalStatus };
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(PERMISSIONS.BULK_UPLOAD);
  if (!auth.ok) return auth.response;

  const { id: jobId } = await context.params;
  const body = await req.json().catch(() => ({}));
  const parsed = retrySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid retry request" },
      { status: 400 }
    );
  }

  const db = getDb();
  const job = db
    .prepare("SELECT * FROM verification_jobs WHERE id = ?")
    .get(jobId) as Record<string, unknown> | undefined;

  if (!job) {
    return NextResponse.json({ error: "Bulk verification job not found" }, { status: 404 });
  }

  // Enforce ownership & RBAC
  if (!isSuperAdmin(auth.user.role) && job.created_by_id !== auth.user.id) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const { mode, itemId, itemIds } = parsed.data;
  const ts = nowIso();

  // --- MODE 1: INDIVIDUAL FAILED RECORD RETRY ---
  if (mode === "single") {
    if (!itemId) {
      return NextResponse.json({ error: "itemId is required for single retry" }, { status: 400 });
    }

    const existing = db
      .prepare("SELECT * FROM verification_job_items WHERE id = ? AND job_id = ?")
      .get(itemId, jobId) as Record<string, unknown> | undefined;

    if (!existing) {
      return NextResponse.json({ error: "Record not found in this batch" }, { status: 404 });
    }

    if (String(existing.status).toUpperCase() === "SUCCESS" || String(existing.status).toUpperCase() === "CACHED") {
      return NextResponse.json(
        { error: "Successful records cannot be retried." },
        { status: 400 }
      );
    }

    // Atomic transition FAILED -> RETRYING prevents duplicate concurrent retries
    const lock = db
      .prepare(`
        UPDATE verification_job_items
        SET status = 'RETRYING',
            retry_status = 'RETRYING',
            last_error_message = COALESCE(error_reason, last_error_message),
            retry_count = COALESCE(retry_count, 0) + 1,
            last_retry_at = ?,
            updated_at = ?
        WHERE id = ? AND job_id = ? AND status = 'FAILED'
      `)
      .run(ts, ts, itemId, jobId);

    if (lock.changes === 0) {
      return NextResponse.json(
        { error: "Record is already retrying or is not in Failed status." },
        { status: 409 }
      );
    }

    const outcome = await executeSingleItemRetry({
      jobId,
      item: existing,
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
    });

    recalcJobCounters(jobId);

    const updatedItem = db
      .prepare("SELECT * FROM verification_job_items WHERE id = ? AND job_id = ?")
      .get(itemId, jobId);

    writeAuditLog({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      action: "BULK_ITEM_RETRY",
      resourceType: "VERIFICATION_JOB_ITEM",
      resourceId: itemId,
      details: { jobId, succeeded: outcome.succeeded, status: outcome.finalStatus },
    });

    return NextResponse.json({
      ok: true,
      succeeded: outcome.succeeded,
      item: updatedItem,
      progress: getJobProgress(jobId),
      errorMessage: outcome.succeeded ? null : outcome.result.errorMessage,
    });
  }

  // --- MODE 2 & 3: RETRY SELECTED / RETRY ALL FAILED ---
  let candidates: Record<string, unknown>[] = [];
  if (mode === "selected") {
    const cleanIds = Array.from(new Set((itemIds || []).filter(Boolean)));
    if (cleanIds.length === 0) {
      return NextResponse.json({ error: "No failed records selected" }, { status: 400 });
    }
    const placeholders = cleanIds.map(() => "?").join(",");
    // Strictly select ONLY FAILED records in this job (never SUCCESS/PENDING/RETRYING)
    candidates = db
      .prepare(`
        SELECT * FROM verification_job_items
        WHERE job_id = ? AND status = 'FAILED' AND id IN (${placeholders})
        ORDER BY row_number ASC
      `)
      .all(jobId, ...cleanIds) as Record<string, unknown>[];
  } else {
    candidates = db
      .prepare(`
        SELECT * FROM verification_job_items
        WHERE job_id = ? AND status = 'FAILED'
        ORDER BY row_number ASC
      `)
      .all(jobId) as Record<string, unknown>[];
  }

  if (candidates.length === 0) {
    return NextResponse.json(
      { ok: false, error: "No failed records available to retry.", retriedCount: 0 },
      { status: 400 }
    );
  }

  // Atomically lock each candidate FAILED -> RETRYING
  const lockStmt = db.prepare(`
    UPDATE verification_job_items
    SET status = 'RETRYING',
        retry_status = 'RETRYING',
        last_error_message = COALESCE(error_reason, last_error_message),
        retry_count = COALESCE(retry_count, 0) + 1,
        last_retry_at = ?,
        updated_at = ?
    WHERE id = ? AND job_id = ? AND status = 'FAILED'
  `);

  const lockedItems: Record<string, unknown>[] = [];
  for (const cand of candidates) {
    const res = lockStmt.run(ts, ts, String(cand.id), jobId);
    if (res.changes > 0) {
      lockedItems.push(cand);
    }
  }

  if (lockedItems.length === 0) {
    return NextResponse.json(
      { error: "Selected failed records are already being retried." },
      { status: 409 }
    );
  }

  // Process sequentially with provider-aware pacing to respect Way2API's 60 req/min limit
  let succeededCount = 0;
  let failedAgainCount = 0;
  let lastErrorMessage: string | null = null;
  let abortedForBalance = false;

  for (let i = 0; i < lockedItems.length; i += 1) {
    const item = lockedItems[i];
    if (abortedForBalance) {
      // Restore locked row cleanly back to FAILED without making doomed API calls
      db.prepare(`
        UPDATE verification_job_items
        SET status = 'FAILED', retry_status = 'FAILED', updated_at = ?
        WHERE id = ? AND job_id = ?
      `).run(nowIso(), String(item.id), jobId);
      failedAgainCount += 1;
      continue;
    }

    let outcome = await executeSingleItemRetry({
      jobId,
      item,
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
    });

    // If hit HTTP 429 rate limit, wait briefly and retry once
    if (!outcome.succeeded && outcome.result.errorCode === "RATE_LIMIT_EXCEEDED") {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      outcome = await executeSingleItemRetry({
        jobId,
        item,
        userId: auth.user.id,
        agencyId: auth.user.agencyId,
      });
    }

    if (outcome.succeeded) {
      succeededCount += 1;
    } else {
      failedAgainCount += 1;
      lastErrorMessage = outcome.result.errorMessage || outcome.result.errorCode || null;
      // Stop hammering provider immediately using structured error codes (never brittle regex on free text)
      const code = outcome.result.errorCode || "";
      if (
        code === "PROVIDER_INSUFFICIENT_BALANCE" ||
        code === "TRIAL_CREDITS_EXHAUSTED" ||
        code === "INVALID_API_KEY" ||
        code === "MISSING_API_KEY" ||
        code === "IP_RESTRICTION" ||
        code === "API_PERMISSION_DENIED" ||
        code === "API_SUBSCRIPTION_UNAVAILABLE" ||
        code === "API_SERVICE_PAUSED" ||
        code === "CUSTOMER_INSUFFICIENT_CREDITS"
      ) {
        abortedForBalance = true;
      }
    }

    recalcJobCounters(jobId);

    // Space requests safely (~1.05s apart) for Way2API 60 req/min limit
    if (i < lockedItems.length - 1 && !abortedForBalance && outcome.result.providerName === "way2api") {
      await new Promise((resolve) => setTimeout(resolve, 1050));
    }
  }

  createNotification({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    type: failedAgainCount === 0 ? "SUCCESS" : "WARNING",
    category: "BULK_RETRY",
    title: "Bulk Retry Completed",
    message: `Retried ${lockedItems.length} failed record(s) in ${String(job.job_code)}: ${succeededCount} successful, ${failedAgainCount} failed again.${lastErrorMessage ? ` Last error: ${lastErrorMessage}` : ""}`,
    linkUrl: "/jobs",
  });

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: mode === "all" ? "BULK_RETRY_ALL_FAILED" : "BULK_RETRY_SELECTED",
    resourceType: "VERIFICATION_JOB",
    resourceId: jobId,
    details: {
      totalRetried: lockedItems.length,
      succeededCount,
      failedAgainCount,
      lastErrorMessage,
      abortedForBalance,
    },
  });

  return NextResponse.json({
    ok: true,
    totalRetried: lockedItems.length,
    succeededCount,
    failedAgainCount,
    lastErrorMessage,
    abortedForBalance,
    progress: getJobProgress(jobId),
  });
}
