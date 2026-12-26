import { EventEmitter } from "node:events";
import { createNotification, getDb, nowIso } from "./db";
import { performSingleVerification } from "./verification-service";
import {
  generateOriginalFormatExcelReport,
  generateReportFile,
  type ExportRow,
} from "./reports";

declare global {
  var __numberiqJobEmitter: EventEmitter | undefined;
  var __numberiqRunningJobs: Set<string> | undefined;
  var __numberiqRecoveryDone: boolean | undefined;
}

export const jobEmitter =
  globalThis.__numberiqJobEmitter || new EventEmitter();
jobEmitter.setMaxListeners(100);
globalThis.__numberiqJobEmitter = jobEmitter;

const runningJobs = globalThis.__numberiqRunningJobs || new Set<string>();
globalThis.__numberiqRunningJobs = runningJobs;

export interface JobProgressPayload {
  jobId: string;
  jobCode: string;
  status: string;
  totalRecords: number;
  processedRecords: number;
  successRecords: number;
  failedRecords: number;
  pendingRecords: number;
  invalidRecords: number;
  duplicateRecords: number;
  cachedRecords: number;
  progressPct: number;
  startedAt: string | null;
  completedAt: string | null;
  speedPerSec: number;
  etaSeconds: number | null;
}

export function getJobProgress(jobId: string): JobProgressPayload | null {
  const db = getDb();
  const job = db
    .prepare("SELECT * FROM verification_jobs WHERE id = ?")
    .get(jobId) as Record<string, unknown> | undefined;
  if (!job) return null;

  const total = Number(job.total_records || 0);
  const valid = Number(job.valid_records || 0);
  const processed = Number(job.processed_records || 0);
  const success = Number(job.success_records || 0);
  const failed = Number(job.failed_records || 0);
  const invalid = Number(job.invalid_records || 0);
  const duplicate = Number(job.duplicate_records || 0);
  const cached = Number(job.cached_records || 0);
  const pending = Math.max(0, Number(job.pending_records || 0));

  const denominator = Math.max(1, valid - duplicate > 0 ? valid - duplicate : total);
  const progressPct =
    job.status === "COMPLETED"
      ? 100
      : Math.min(99, Math.round((processed / denominator) * 100));

  const startedAt = (job.started_at as string) || null;
  let speedPerSec = 0;
  let etaSeconds: number | null = null;
  if (startedAt && processed > 0) {
    const elapsedSec = Math.max(1, (Date.now() - new Date(startedAt).getTime()) / 1000);
    speedPerSec = Number((processed / elapsedSec).toFixed(2));
    if (pending > 0 && speedPerSec > 0) {
      etaSeconds = Math.ceil(pending / speedPerSec);
    }
  }

  return {
    jobId: String(job.id),
    jobCode: String(job.job_code),
    status: String(job.status),
    totalRecords: total,
    processedRecords: processed,
    successRecords: success,
    failedRecords: failed,
    pendingRecords: pending,
    invalidRecords: invalid,
    duplicateRecords: duplicate,
    cachedRecords: cached,
    progressPct,
    startedAt,
    completedAt: (job.completed_at as string) || null,
    speedPerSec,
    etaSeconds,
  };
}

function emitJobProgress(jobId: string) {
  const payload = getJobProgress(jobId);
  if (payload) {
    jobEmitter.emit(`job:${jobId}`, payload);
  }
}

export function recalcJobCounters(jobId: string) {
  const db = getDb();
  const counts = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status IN ('PENDING', 'RETRYING') AND format_valid = 1 AND is_duplicate = 0 THEN 1 ELSE 0 END) as pending_cnt,
        SUM(CASE WHEN status IN ('SUCCESS', 'CACHED') THEN 1 ELSE 0 END) as success_cnt,
        SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) as failed_cnt,
        SUM(CASE WHEN status = 'CACHED' OR is_cached = 1 THEN 1 ELSE 0 END) as cached_cnt,
        SUM(CASE WHEN status IN ('SUCCESS', 'CACHED', 'FAILED') THEN 1 ELSE 0 END) as processed_cnt
      FROM verification_job_items
      WHERE job_id = ?
    `)
    .get(jobId) as Record<string, number | null>;

  db.prepare(`
    UPDATE verification_jobs
    SET pending_records = ?,
        success_records = ?,
        failed_records = ?,
        cached_records = ?,
        processed_records = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    counts.pending_cnt || 0,
    counts.success_cnt || 0,
    counts.failed_cnt || 0,
    counts.cached_cnt || 0,
    counts.processed_cnt || 0,
    nowIso(),
    jobId
  );
}

/**
 * Starts or resumes background processing for a verification job.
 * Runs asynchronously on the Node backend so it continues even if the browser closes.
 */
export function startJobProcessing(jobId: string) {
  if (runningJobs.has(jobId)) return;
  runningJobs.add(jobId);

  void processJobLoop(jobId).finally(() => {
    runningJobs.delete(jobId);
  });
}

async function processJobLoop(jobId: string) {
  const db = getDb();
  const job = db
    .prepare("SELECT * FROM verification_jobs WHERE id = ?")
    .get(jobId) as Record<string, unknown> | undefined;

  if (!job) return;
  if (["COMPLETED", "CANCELLED"].includes(String(job.status))) return;

  const ts = nowIso();
  db.prepare(`
    UPDATE verification_jobs
    SET status = 'PROCESSING', started_at = COALESCE(started_at, ?), paused_at = NULL, updated_at = ?
    WHERE id = ?
  `).run(ts, ts, jobId);
  emitJobProgress(jobId);

  const concurrency = Math.min(Math.max(Number(job.concurrency || 3), 1), 10);
  const agencyId = (job.agency_id as string) || null;
  const userId = (job.created_by_id as string) || null;
  const forceRefresh = Boolean(job.force_refresh);
  const approvedBudget = Number(job.approved_budget || 0);
  let budgetUsed = 0;

  while (true) {
    // Re-check job status before pulling next batch (handles pause/cancel)
    const freshJob = db
      .prepare("SELECT status FROM verification_jobs WHERE id = ?")
      .get(jobId) as { status: string } | undefined;

    if (!freshJob || freshJob.status !== "PROCESSING") {
      emitJobProgress(jobId);
      return;
    }

    const batch = db
      .prepare(`
        SELECT * FROM verification_job_items
        WHERE job_id = ? AND status = 'PENDING' AND format_valid = 1 AND is_duplicate = 0
        ORDER BY row_number ASC
        LIMIT ?
      `)
      .all(jobId, concurrency) as Record<string, unknown>[];

    if (batch.length === 0) {
      break;
    }

    await Promise.all(
      batch.map(async (item) => {
        if (approvedBudget > 0 && budgetUsed >= approvedBudget) {
          db.prepare(`
            UPDATE verification_job_items
            SET status = 'FAILED', error_reason = 'Approved job usage budget exhausted', updated_at = ?
            WHERE id = ?
          `).run(nowIso(), String(item.id));
          return;
        }

        const result = await performSingleVerification({
          rawInput: String(item.original_number),
          userId,
          agencyId,
          jobId,
          customerRef: (item.customer_ref as string) || null,
          customerName: (item.customer_name as string) || null,
          forceRefresh,
        });

        if (!result.isCached && result.lookupMode === "LIVE") {
          budgetUsed += 1;
        }

        db.prepare(`
          UPDATE verification_job_items
          SET status = ?,
              is_cached = ?,
              raw_operator = ?,
              normalized_operator = ?,
              telecom_circle = ?,
              mnp_status = ?,
              provider_name = ?,
              lookup_mode = ?,
              error_reason = ?,
              attempts = attempts + 1,
              processing_ms = ?,
              verified_at = ?,
              updated_at = ?
          WHERE id = ?
        `).run(
          result.status,
          result.isCached ? 1 : 0,
          result.rawOperator,
          result.normalizedOperator,
          result.telecomCircle,
          result.mnpStatus,
          result.providerName,
          result.lookupMode,
          result.errorMessage,
          result.processingMs,
          result.verifiedAt,
          nowIso(),
          String(item.id)
        );
      })
    );

    recalcJobCounters(jobId);
    emitJobProgress(jobId);

    // Space batches to stay safely under Way2API's 60 req/min limit (1 req/sec per call)
    const batchDelayMs = Math.max(120, Math.ceil((batch.length * 1050)));
    await new Promise((resolve) => setTimeout(resolve, batchDelayMs));
  }

  recalcJobCounters(jobId);
  const doneTs = nowIso();
  db.prepare(`
    UPDATE verification_jobs
    SET status = 'COMPLETED', completed_at = ?, updated_at = ?
    WHERE id = ?
  `).run(doneTs, doneTs, jobId);

  // Auto-generate Excel & CSV completion reports
  try {
    const items = db
      .prepare("SELECT * FROM verification_job_items WHERE job_id = ? ORDER BY row_number ASC")
      .all(jobId) as Record<string, unknown>[];

    const rows: ExportRow[] = items.map((it) => ({
      customerRef: (it.customer_ref as string) || null,
      customerName: (it.customer_name as string) || null,
      originalNumber: String(it.original_number),
      normalizedNumber: (it.normalized_number as string) || null,
      currentOperator: (it.normalized_operator as string) || null,
      rawOperator: (it.raw_operator as string) || null,
      telecomCircle: (it.telecom_circle as string) || null,
      mnpStatus: (it.mnp_status as string) || "Not Available",
      formatValid: Boolean(it.format_valid),
      status: String(it.status),
      lookupMode: String(it.lookup_mode || "DEMO"),
      errorReason: (it.error_reason as string) || null,
      providerName: (it.provider_name as string) || null,
      processingMs: (it.processing_ms as number) ?? null,
      verifiedAt: (it.verified_at as string) || null,
      extra: it.original_data_json ? JSON.parse(String(it.original_data_json)) : undefined,
    }));

    const jobName = String(job.name || job.job_code);

    // Preserve exact original Excel format if job came from an uploaded .xlsx file
    if (job.uploaded_file_id) {
      const uploadedFile = db
        .prepare("SELECT storage_path FROM uploaded_files WHERE id = ?")
        .get(String(job.uploaded_file_id)) as { storage_path: string } | undefined;
      if (uploadedFile?.storage_path) {
        await generateOriginalFormatExcelReport({
          name: `${jobName} (Original Format Updated)`,
          originalFilePath: uploadedFile.storage_path,
          items: items.map((it) => ({
            rowNumber: Number(it.row_number),
            originalNumber: String(it.original_number),
            normalizedNumber: (it.normalized_number as string) || null,
            normalizedOperator: (it.normalized_operator as string) || null,
            rawOperator: (it.raw_operator as string) || null,
            telecomCircle: (it.telecom_circle as string) || null,
            status: String(it.status),
          })),
          agencyId,
          createdById: userId,
          jobId,
        });
      }
    }

    await generateReportFile({
      name: `${jobName} (Full Report Excel)`,
      reportType: "BULK_VERIFICATION",
      format: "XLSX",
      rows,
      agencyId,
      createdById: userId,
      jobId,
    });
    await generateReportFile({
      name: `${jobName} (CSV)`,
      reportType: "BULK_VERIFICATION",
      format: "CSV",
      rows,
      agencyId,
      createdById: userId,
      jobId,
    });
  } catch (err) {
    console.error("[auto_report_error]", err);
  }

  createNotification({
    userId,
    agencyId,
    type: "SUCCESS",
    category: "BULK_JOB",
    title: "Bulk Verification Completed",
    message: `Job ${String(job.job_code)} (${String(job.name)}) has finished processing. Excel and CSV reports are ready to download.`,
    linkUrl: `/jobs`,
  });

  emitJobProgress(jobId);
}

/**
 * Automatically resumes any jobs that were left PROCESSING across a server restart.
 */
export function recoverInterruptedJobs() {
  if (globalThis.__numberiqRecoveryDone) return;
  globalThis.__numberiqRecoveryDone = true;
  try {
    const db = getDb();
    const stuck = db
      .prepare("SELECT id FROM verification_jobs WHERE status = 'PROCESSING'")
      .all() as { id: string }[];
    for (const j of stuck) {
      startJobProcessing(j.id);
    }
  } catch (err) {
    console.error("[job_recovery_error]", err);
  }
}
