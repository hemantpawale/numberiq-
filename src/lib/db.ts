import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { encryptSecret } from "./crypto";
import { PERMISSIONS, ROLE_LABELS, type RoleName } from "./rbac";

const DB_DIR = path.resolve(process.cwd(), "data");
const DB_PATH = process.env.SQLITE_DB_PATH
  ? path.resolve(process.cwd(), process.env.SQLITE_DB_PATH)
  : path.join(DB_DIR, "numberiq.db");

export const STORAGE_DIR = process.env.STORAGE_DIR
  ? path.resolve(process.cwd(), process.env.STORAGE_DIR)
  : path.resolve(process.cwd(), "storage");

declare global {
  var __numberiqSqliteDb: DatabaseSync | undefined;
  var __numberiqDbReady: boolean | undefined;
}

export function newId(prefix = "id"): string {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function getDb(): DatabaseSync {
  if (!globalThis.__numberiqSqliteDb) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    fs.mkdirSync(path.join(STORAGE_DIR, "uploads"), { recursive: true });
    fs.mkdirSync(path.join(STORAGE_DIR, "reports"), { recursive: true });

    const db = new DatabaseSync(DB_PATH);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA busy_timeout = 5000;");
    globalThis.__numberiqSqliteDb = db;
  }

  if (!globalThis.__numberiqDbReady) {
    initSchema(globalThis.__numberiqSqliteDb);
    seedDefaults(globalThis.__numberiqSqliteDb);
    globalThis.__numberiqDbReady = true;
  }

  return globalThis.__numberiqSqliteDb;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agencies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      contact_email TEXT,
      contact_phone TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      daily_request_limit INTEGER NOT NULL DEFAULT 5000,
      monthly_request_limit INTEGER NOT NULL DEFAULT 100000,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      role TEXT NOT NULL DEFAULT 'EMPLOYEE',
      agency_id TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      email_verified INTEGER NOT NULL DEFAULT 0,
      two_factor_enabled INTEGER NOT NULL DEFAULT 0,
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      last_login_at TEXT,
      last_login_ip TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      description TEXT,
      is_system INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      module TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT,
      ip_address TEXT,
      remember_me INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contact_groups (
      id TEXT PRIMARY KEY,
      agency_id TEXT,
      name TEXT NOT NULL,
      description TEXT,
      color TEXT NOT NULL DEFAULT '#2563EB',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contact_tags (
      id TEXT PRIMARY KEY,
      agency_id TEXT,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#64748B',
      created_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      agency_id TEXT,
      group_id TEXT,
      created_by_id TEXT,
      customer_ref TEXT,
      full_name TEXT,
      original_number TEXT NOT NULL,
      normalized_number TEXT NOT NULL,
      country_code TEXT NOT NULL DEFAULT '+91',
      current_operator TEXT,
      raw_operator TEXT,
      telecom_circle TEXT,
      mnp_status TEXT NOT NULL DEFAULT 'Not Available',
      format_valid INTEGER NOT NULL DEFAULT 0,
      last_verification_status TEXT NOT NULL DEFAULT 'PENDING',
      last_verified_at TEXT,
      last_provider TEXT,
      notes TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      custom_fields_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL,
      FOREIGN KEY (group_id) REFERENCES contact_groups(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_contacts_normalized ON contacts(normalized_number);
    CREATE INDEX IF NOT EXISTS idx_contacts_agency ON contacts(agency_id);

    CREATE TABLE IF NOT EXISTS provider_configurations (
      id TEXT PRIMARY KEY,
      provider_name TEXT NOT NULL UNIQUE,
      api_type TEXT NOT NULL DEFAULT 'OPERATOR_LOOKUP',
      api_version TEXT NOT NULL DEFAULT 'V4',
      base_url TEXT NOT NULL DEFAULT 'https://api.datayuge.com',
      api_path TEXT,
      api_key_encrypted TEXT,
      api_key_last4 TEXT,
      http_method TEXT NOT NULL DEFAULT 'GET',
      timeout_ms INTEGER NOT NULL DEFAULT 30000,
      max_concurrency INTEGER NOT NULL DEFAULT 5,
      rate_limit_per_minute INTEGER NOT NULL DEFAULT 120,
      max_daily_requests INTEGER NOT NULL DEFAULT 10000,
      max_monthly_requests INTEGER NOT NULL DEFAULT 250000,
      retry_limit INTEGER NOT NULL DEFAULT 3,
      cache_duration_hours INTEGER NOT NULL DEFAULT 168,
      estimated_cost_per_req REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'INR',
      is_enabled INTEGER NOT NULL DEFAULT 0,
      demo_mode INTEGER NOT NULL DEFAULT 1,
      last_health_status TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
      last_health_message TEXT,
      last_health_check_at TEXT,
      updated_by_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS uploaded_files (
      id TEXT PRIMARY KEY,
      agency_id TEXT,
      uploaded_by_id TEXT,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      file_hash TEXT NOT NULL,
      sheet_names_json TEXT,
      detected_columns_json TEXT,
      total_rows INTEGER NOT NULL DEFAULT 0,
      storage_path TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL,
      FOREIGN KEY (uploaded_by_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS verification_jobs (
      id TEXT PRIMARY KEY,
      job_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      agency_id TEXT,
      created_by_id TEXT,
      uploaded_file_id TEXT,
      source_type TEXT NOT NULL DEFAULT 'UPLOAD',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      lookup_mode TEXT NOT NULL DEFAULT 'DEMO',
      approved_budget INTEGER NOT NULL DEFAULT 0,
      total_records INTEGER NOT NULL DEFAULT 0,
      valid_records INTEGER NOT NULL DEFAULT 0,
      invalid_records INTEGER NOT NULL DEFAULT 0,
      duplicate_records INTEGER NOT NULL DEFAULT 0,
      empty_records INTEGER NOT NULL DEFAULT 0,
      cached_records INTEGER NOT NULL DEFAULT 0,
      unique_to_lookup INTEGER NOT NULL DEFAULT 0,
      processed_records INTEGER NOT NULL DEFAULT 0,
      success_records INTEGER NOT NULL DEFAULT 0,
      failed_records INTEGER NOT NULL DEFAULT 0,
      pending_records INTEGER NOT NULL DEFAULT 0,
      column_mapping_json TEXT,
      concurrency INTEGER NOT NULL DEFAULT 5,
      retry_limit INTEGER NOT NULL DEFAULT 3,
      force_refresh INTEGER NOT NULL DEFAULT 0,
      started_at TEXT,
      paused_at TEXT,
      completed_at TEXT,
      error_summary TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (uploaded_file_id) REFERENCES uploaded_files(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON verification_jobs(status);
    CREATE INDEX IF NOT EXISTS idx_jobs_agency ON verification_jobs(agency_id);

    CREATE TABLE IF NOT EXISTS verification_job_items (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      row_number INTEGER NOT NULL,
      customer_ref TEXT,
      customer_name TEXT,
      original_number TEXT NOT NULL,
      normalized_number TEXT,
      original_data_json TEXT,
      format_valid INTEGER NOT NULL DEFAULT 0,
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      is_empty INTEGER NOT NULL DEFAULT 0,
      is_cached INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      raw_operator TEXT,
      normalized_operator TEXT,
      telecom_circle TEXT,
      mnp_status TEXT NOT NULL DEFAULT 'Not Available',
      provider_name TEXT,
      lookup_mode TEXT NOT NULL DEFAULT 'DEMO',
      error_reason TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      processing_ms INTEGER,
      verified_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (job_id) REFERENCES verification_jobs(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_job_items_job_status ON verification_job_items(job_id, status);
    CREATE INDEX IF NOT EXISTS idx_job_items_normalized ON verification_job_items(normalized_number);

    CREATE TABLE IF NOT EXISTS verification_requests (
      id TEXT PRIMARY KEY,
      request_ref TEXT NOT NULL UNIQUE,
      agency_id TEXT,
      user_id TEXT,
      job_id TEXT,
      customer_ref TEXT,
      customer_name TEXT,
      original_input TEXT NOT NULL,
      normalized_number TEXT,
      country_code TEXT NOT NULL DEFAULT '+91',
      format_valid INTEGER NOT NULL DEFAULT 0,
      validation_error TEXT,
      lookup_mode TEXT NOT NULL DEFAULT 'DEMO',
      verification_type TEXT NOT NULL DEFAULT 'OPERATOR_LOOKUP',
      provider_name TEXT NOT NULL DEFAULT 'datayuge',
      api_version TEXT NOT NULL DEFAULT 'V4',
      force_refresh INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      is_cached INTEGER NOT NULL DEFAULT 0,
      processing_ms INTEGER,
      error_reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (job_id) REFERENCES verification_jobs(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vreq_created ON verification_requests(created_at);
    CREATE INDEX IF NOT EXISTS idx_vreq_normalized ON verification_requests(normalized_number);
    CREATE INDEX IF NOT EXISTS idx_vreq_agency ON verification_requests(agency_id);

    CREATE TABLE IF NOT EXISTS verification_results (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      agency_id TEXT,
      normalized_number TEXT NOT NULL,
      original_number TEXT NOT NULL,
      raw_operator TEXT,
      normalized_operator TEXT NOT NULL DEFAULT 'Unknown',
      telecom_circle TEXT NOT NULL DEFAULT 'Not Available',
      mnp_status TEXT NOT NULL DEFAULT 'Not Available',
      country TEXT NOT NULL DEFAULT 'India (+91)',
      format_valid INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'SUCCESS',
      lookup_mode TEXT NOT NULL DEFAULT 'DEMO',
      provider_name TEXT NOT NULL DEFAULT 'datayuge',
      api_version TEXT NOT NULL DEFAULT 'V4',
      raw_response_json TEXT,
      error_reason TEXT,
      is_cached INTEGER NOT NULL DEFAULT 0,
      fresh_until TEXT,
      processing_ms INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT NOT NULL,
      FOREIGN KEY (request_id) REFERENCES verification_requests(id) ON DELETE CASCADE,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vres_normalized ON verification_results(normalized_number);
    CREATE INDEX IF NOT EXISTS idx_vres_operator ON verification_results(normalized_operator);
    CREATE INDEX IF NOT EXISTS idx_vres_circle ON verification_results(telecom_circle);
    CREATE INDEX IF NOT EXISTS idx_vres_verified ON verification_results(verified_at);

    CREATE TABLE IF NOT EXISTS generated_reports (
      id TEXT PRIMARY KEY,
      report_code TEXT NOT NULL UNIQUE,
      agency_id TEXT,
      created_by_id TEXT,
      job_id TEXT,
      name TEXT NOT NULL,
      report_type TEXT NOT NULL,
      format TEXT NOT NULL,
      filters_json TEXT,
      row_count INTEGER NOT NULL DEFAULT 0,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      storage_path TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (job_id) REFERENCES verification_jobs(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS api_usage_logs (
      id TEXT PRIMARY KEY,
      agency_id TEXT,
      user_id TEXT,
      job_id TEXT,
      request_ref TEXT,
      provider_name TEXT NOT NULL DEFAULT 'datayuge',
      api_version TEXT NOT NULL DEFAULT 'V4',
      lookup_mode TEXT NOT NULL DEFAULT 'DEMO',
      http_status INTEGER,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      success INTEGER NOT NULL DEFAULT 0,
      is_cached INTEGER NOT NULL DEFAULT 0,
      is_duplicate_saved INTEGER NOT NULL DEFAULT 0,
      billable_estimate INTEGER NOT NULL DEFAULT 0,
      estimated_cost REAL NOT NULL DEFAULT 0,
      error_code TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_usage_created ON api_usage_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_usage_agency ON api_usage_logs(agency_id);

    CREATE TABLE IF NOT EXISTS automation_rules (
      id TEXT PRIMARY KEY,
      agency_id TEXT,
      created_by_id TEXT,
      name TEXT NOT NULL,
      description TEXT,
      rule_type TEXT NOT NULL,
      schedule TEXT NOT NULL DEFAULT 'DAILY',
      cron_expression TEXT,
      budget_limit INTEGER NOT NULL DEFAULT 1000,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      config_json TEXT NOT NULL DEFAULT '{}',
      last_run_at TEXT,
      next_run_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS automation_runs (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'RUNNING',
      processed INTEGER NOT NULL DEFAULT 0,
      succeeded INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      summary TEXT,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (rule_id) REFERENCES automation_rules(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      agency_id TEXT,
      type TEXT NOT NULL DEFAULT 'INFO',
      category TEXT NOT NULL DEFAULT 'SYSTEM',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link_url TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_notif_user_read ON notifications(user_id, is_read);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      agency_id TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      details_json TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

    CREATE TABLE IF NOT EXISTS application_settings (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      value_json TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'GENERAL',
      description TEXT,
      updated_at TEXT NOT NULL
    );
  `);
}

function seedDefaults(db: DatabaseSync) {
  const ts = nowIso();

  // Seed roles
  const insertRole = db.prepare(`
    INSERT OR IGNORE INTO roles (id, name, label, description, is_system, created_at)
    VALUES (?, ?, ?, ?, 1, ?)
  `);
  const roleDescriptions: Record<RoleName, string> = {
    SUPER_ADMIN: "Full platform administration, API configuration, and all agency oversight",
    AGENCY_ADMIN: "Manage own agency users, bulk verification, contacts, and reports",
    MANAGER: "Monitor assigned jobs, analytics, and team verification performance",
    EMPLOYEE: "Single and bulk number verification with assigned contact access",
    VIEWER: "Read-only access to dashboards, verification history, and reports",
  };
  for (const [role, label] of Object.entries(ROLE_LABELS) as [RoleName, string][]) {
    insertRole.run(`role_${role.toLowerCase()}`, role, label, roleDescriptions[role], ts);
  }

  // Seed permissions
  const insertPerm = db.prepare(`
    INSERT OR IGNORE INTO permissions (id, key, label, module) VALUES (?, ?, ?, ?)
  `);
  for (const key of Object.values(PERMISSIONS)) {
    const [mod] = key.split(":");
    insertPerm.run(`perm_${key.replace(":", "_")}`, key, key.replace(":", " ").toUpperCase(), mod.toUpperCase());
  }

  // Seed default headquarters agency
  const existingAgency = db.prepare("SELECT id FROM agencies LIMIT 1").get() as { id: string } | undefined;
  const primaryAgencyId = existingAgency?.id || "agency_primary";
  if (!existingAgency) {
    db.prepare(`
      INSERT INTO agencies (id, name, code, contact_email, status, daily_request_limit, monthly_request_limit, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'ACTIVE', 10000, 250000, ?, ?, ?)
    `).run(
      primaryAgencyId,
      "Solvance HQ",
      "SOL-HQ",
      "ops@solvance.local",
      "Default primary workspace agency",
      ts,
      ts
    );
  }

  // Resolve optional env-driven provider bootstrap (prevents Live -> Demo reset on ephemeral hosts like Render Free)
  const envActiveProvider =
    (process.env.ACTIVE_OPERATOR_PROVIDER || "").toLowerCase() === "way2api"
      ? "way2api"
      : "datayuge";
  const envDemoMode = (process.env.DEMO_MODE || "true").toLowerCase() !== "false";
  const envWay2ApiKey = (process.env.WAY2API_API_KEY || "").trim();
  const envWay2ApiKeyEnc = envWay2ApiKey ? encryptSecret(envWay2ApiKey) : null;
  const envWay2ApiLast4 = envWay2ApiKey ? envWay2ApiKey.slice(-4) : null;
  const envWay2ApiLive = !envDemoMode && envActiveProvider === "way2api" && Boolean(envWay2ApiKey);

  const envDatayugeKey = (process.env.DATAYUGE_API_KEY || "").trim();
  const envDatayugeKeyEnc = envDatayugeKey ? encryptSecret(envDatayugeKey) : null;
  const envDatayugeLast4 = envDatayugeKey ? envDatayugeKey.slice(-4) : null;
  const envDatayugePath = (process.env.DATAYUGE_API_PATH || "").trim() || null;
  const envDatayugeLive =
    !envDemoMode && envActiveProvider === "datayuge" && Boolean(envDatayugeKey && envDatayugePath);

  // Seed Provider Configurations (Datayuge Operator Lookup + HLR Not Configured)
  db.prepare(`
    INSERT OR IGNORE INTO provider_configurations (
      id, provider_name, api_type, api_version, base_url, api_path, api_key_encrypted, api_key_last4, http_method,
      timeout_ms, max_concurrency, rate_limit_per_minute, max_daily_requests, max_monthly_requests,
      retry_limit, cache_duration_hours, estimated_cost_per_req, currency,
      is_enabled, demo_mode, last_health_status, last_health_message, created_at, updated_at
    ) VALUES (?, 'datayuge', 'OPERATOR_LOOKUP', ?, ?, ?, ?, ?, 'GET',
      30000, 5, 120, 10000, 250000, 3, 168, 0, 'INR',
      ?, ?, ?, ?, ?, ?)
  `).run(
    "cfg_datayuge",
    (process.env.DATAYUGE_API_VERSION || "V4").toUpperCase() === "V1" ? "V1" : "V4",
    process.env.DATAYUGE_BASE_URL || "https://api.datayuge.com",
    envDatayugePath,
    envDatayugeKeyEnc,
    envDatayugeLast4,
    envDatayugeLive ? 1 : 0,
    envDatayugeLive ? 0 : 1,
    envDatayugeLive ? "CONFIGURED" : "DEMO_MODE",
    envDatayugeLive
      ? "Loaded from environment variables. Live Mode enabled."
      : "Running in Demo Mode. Configure Datayuge API key and account-specific path to enable Live Mode.",
    ts,
    ts
  );

  db.prepare(`
    INSERT OR IGNORE INTO provider_configurations (
      id, provider_name, api_type, api_version, base_url, api_path, http_method,
      timeout_ms, max_concurrency, rate_limit_per_minute, max_daily_requests, max_monthly_requests,
      retry_limit, cache_duration_hours, estimated_cost_per_req, currency,
      is_enabled, demo_mode, last_health_status, last_health_message, created_at, updated_at
    ) VALUES (?, 'datayuge-hlr', 'HLR_LOOKUP', 'V1', 'https://api.datayuge.com', NULL, 'GET',
      30000, 2, 30, 1000, 25000, 1, 24, 0, 'INR',
      0, 0, 'NOT_CONFIGURED', 'HLR Lookup API credentials have not been configured.', ?, ?)
  `).run("cfg_datayuge_hlr", ts, ts);

  // Seed Way2API Operator & Circle configuration (independent)
  db.prepare(`
    INSERT OR IGNORE INTO provider_configurations (
      id, provider_name, api_type, api_version, base_url, api_path, api_key_encrypted, api_key_last4, http_method,
      timeout_ms, max_concurrency, rate_limit_per_minute, max_daily_requests, max_monthly_requests,
      retry_limit, cache_duration_hours, estimated_cost_per_req, currency,
      is_enabled, demo_mode, last_health_status, last_health_message, created_at, updated_at
    ) VALUES (?, 'way2api', 'OPERATOR_LOOKUP', 'V1', ?, ?, ?, ?, 'POST',
      30000, 3, 5000, 10000, 300000, 1000, 168, 0, 'INR',
      ?, ?, ?, ?, ?, ?)
  `).run(
    "cfg_way2api",
    process.env.WAY2API_BASE_URL || "https://app.way2api.com",
    process.env.WAY2API_API_PATH || "/api/v1/operator-circle/check",
    envWay2ApiKeyEnc,
    envWay2ApiLast4,
    envWay2ApiLive ? 1 : 0,
    envWay2ApiLive ? 0 : 1,
    envWay2ApiLive ? "CONFIGURED" : "NOT_CONFIGURED",
    envWay2ApiLive
      ? "Loaded from environment variables. Way2API Live Mode enabled."
      : "Way2API credentials have not been configured yet.",
    ts,
    ts
  );

  // Ensure existing DB rows stay hydrated from env vars across restarts/redeploys (never wipe saved DB keys)
  if (envWay2ApiKey) {
    const w2Row = db
      .prepare("SELECT api_key_encrypted, is_enabled, demo_mode FROM provider_configurations WHERE provider_name = 'way2api'")
      .get() as { api_key_encrypted: string | null; is_enabled: number; demo_mode: number } | undefined;
    if (w2Row && !w2Row.api_key_encrypted) {
      db.prepare(`
        UPDATE provider_configurations
        SET api_key_encrypted = ?, api_key_last4 = ?,
            is_enabled = CASE WHEN ? = 1 THEN 1 ELSE is_enabled END,
            demo_mode = CASE WHEN ? = 1 THEN 0 ELSE demo_mode END,
            last_health_status = CASE WHEN ? = 1 THEN 'CONFIGURED' ELSE last_health_status END,
            updated_at = ?
        WHERE provider_name = 'way2api'
      `).run(
        envWay2ApiKeyEnc,
        envWay2ApiLast4,
        envWay2ApiLive ? 1 : 0,
        envWay2ApiLive ? 1 : 0,
        envWay2ApiLive ? 1 : 0,
        ts
      );
    }
  }

  // Safe non-destructive schema migration for Way2API & Bulk Retry columns
  const alterStatements = [
    "ALTER TABLE verification_results ADD COLUMN number_type TEXT NOT NULL DEFAULT 'Not Available'",
    "ALTER TABLE verification_results ADD COLUMN provider_order_id TEXT",
    "ALTER TABLE verification_job_items ADD COLUMN number_type TEXT NOT NULL DEFAULT 'Not Available'",
    "ALTER TABLE verification_job_items ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE verification_job_items ADD COLUMN last_retry_at TEXT",
    "ALTER TABLE verification_job_items ADD COLUMN last_error_message TEXT",
    "ALTER TABLE verification_job_items ADD COLUMN retry_status TEXT",
  ];
  for (const stmt of alterStatements) {
    try {
      db.exec(stmt);
    } catch {
      // Column already exists
    }
  }

  // Seed default Application Settings
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO application_settings (id, key, value_json, category, description, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertSetting.run("set_brand", "brand_name", JSON.stringify("NumberIQ"), "GENERAL", "Platform display name", ts);
  insertSetting.run("set_active_provider", "active_operator_provider", JSON.stringify(envActiveProvider), "PROVIDER", "Single active operator lookup provider (datayuge or way2api)", ts);
  insertSetting.run("set_retention", "data_retention_days", JSON.stringify(365), "COMPLIANCE", "Retention period for verification logs in days", ts);
  insertSetting.run("set_cache", "default_cache_hours", JSON.stringify(168), "VERIFICATION", "Reuse cached results within this window (hours)", ts);
  insertSetting.run("set_alerts", "quota_alert_threshold_pct", JSON.stringify(80), "ALERTS", "Alert admins when daily/monthly usage crosses percentage", ts);

  // Seed initial Super Admin ONLY if zero users exist (respects env vars; no hardcoded prod password)
  const userCount = (db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number }).c;
  if (userCount === 0) {
    const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || "admin@numberiq.local").toLowerCase();
    const envPassword = process.env.INITIAL_ADMIN_PASSWORD;
    // For local development convenience when DEMO_MODE is active, allow setup via /login setup or env
    const initialPassword =
      envPassword && envPassword.length >= 8
        ? envPassword
        : process.env.NODE_ENV === "production"
          ? crypto.randomBytes(24).toString("base64url")
          : "Admin@12345";
    const hash = bcrypt.hashSync(initialPassword, 10);
    const adminId = "user_super_admin";

    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, role, agency_id, status, email_verified, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'SUPER_ADMIN', ?, 'ACTIVE', 1, ?, ?)
    `).run(
      adminId,
      adminEmail,
      hash,
      process.env.INITIAL_ADMIN_NAME || "System Administrator",
      primaryAgencyId,
      ts,
      ts
    );

    db.prepare(`
      INSERT INTO notifications (id, user_id, agency_id, type, category, title, message, link_url, is_read, created_at)
      VALUES (?, ?, ?, 'INFO', 'SYSTEM', ?, ?, ?, 0, ?)
    `).run(
      newId("ntf"),
      adminId,
      primaryAgencyId,
      "Welcome to NumberIQ",
      "NumberIQ is running in Demo Mode. Visit API Configuration to connect your live Datayuge Operator Lookup API credentials.",
      "/admin/api-config",
      ts
    );

    // Seed starter automation rules (disabled by default until authorized)
    db.prepare(`
      INSERT INTO automation_rules (id, agency_id, created_by_id, name, description, rule_type, schedule, budget_limit, is_enabled, config_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      "rule_stale_reverify",
      primaryAgencyId,
      adminId,
      "Reverify Outdated Contacts",
      "Automatically re-checks contacts whose last operator lookup is older than 30 days.",
      "STALE_REVERIFY",
      "WEEKLY",
      500,
      0,
      JSON.stringify({ staleDays: 30, notifyOnComplete: true }),
      ts,
      ts
    );
    db.prepare(`
      INSERT INTO automation_rules (id, agency_id, created_by_id, name, description, rule_type, schedule, budget_limit, is_enabled, config_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      "rule_quota_alert",
      primaryAgencyId,
      adminId,
      "Quota Threshold Alert",
      "Monitors daily and monthly API consumption and notifies administrators at 80% utilization.",
      "QUOTA_ALERT",
      "DAILY",
      0,
      1,
      JSON.stringify({ thresholdPct: 80 }),
      ts,
      ts
    );
  }
}

export function writeAuditLog(params: {
  userId?: string | null;
  agencyId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, agency_id, action, resource_type, resource_id, details_json, ip_address, user_agent, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId("aud"),
      params.userId || null,
      params.agencyId || null,
      params.action,
      params.resourceType,
      params.resourceId || null,
      params.details ? JSON.stringify(params.details) : null,
      params.ipAddress || null,
      params.userAgent || null,
      nowIso()
    );
  } catch (err) {
    console.error("[audit_log_error]", err);
  }
}

export function createNotification(params: {
  userId?: string | null;
  agencyId?: string | null;
  type: "INFO" | "SUCCESS" | "WARNING" | "ERROR";
  category?: string;
  title: string;
  message: string;
  linkUrl?: string | null;
}) {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO notifications (id, user_id, agency_id, type, category, title, message, link_url, is_read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      newId("ntf"),
      params.userId || null,
      params.agencyId || null,
      params.type,
      params.category || "SYSTEM",
      params.title,
      params.message,
      params.linkUrl || null,
      nowIso()
    );
  } catch (err) {
    console.error("[notification_error]", err);
  }
}
