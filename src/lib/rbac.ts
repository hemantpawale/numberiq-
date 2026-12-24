export type RoleName =
  | "SUPER_ADMIN"
  | "AGENCY_ADMIN"
  | "MANAGER"
  | "EMPLOYEE"
  | "VIEWER";

export const ROLE_LABELS: Record<RoleName, string> = {
  SUPER_ADMIN: "Super Admin",
  AGENCY_ADMIN: "Agency Admin",
  MANAGER: "Manager",
  EMPLOYEE: "Employee",
  VIEWER: "Viewer",
};

export const PERMISSIONS = {
  DASHBOARD_VIEW: "dashboard:view",
  LOOKUP_SINGLE: "lookup:single",
  LOOKUP_RAW_VIEW: "lookup:raw_view",
  BULK_UPLOAD: "bulk:upload",
  BULK_MANAGE: "bulk:manage",
  HISTORY_VIEW: "history:view",
  HISTORY_DELETE: "history:delete",
  CONTACTS_VIEW: "contacts:view",
  CONTACTS_EDIT: "contacts:edit",
  ANALYTICS_VIEW: "analytics:view",
  REPORTS_VIEW: "reports:view",
  REPORTS_EXPORT: "reports:export",
  AUTOMATION_VIEW: "automation:view",
  AUTOMATION_MANAGE: "automation:manage",
  NOTIFICATIONS_VIEW: "notifications:view",
  API_CONFIG_MANAGE: "api:config_manage",
  API_USAGE_VIEW: "api:usage_view",
  USERS_MANAGE: "users:manage",
  AGENCIES_MANAGE: "agencies:manage",
  AUDIT_LOGS_VIEW: "audit:view",
  SETTINGS_MANAGE: "settings:manage",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_PERMISSIONS: Record<RoleName, PermissionKey[]> = {
  SUPER_ADMIN: Object.values(PERMISSIONS),
  AGENCY_ADMIN: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.LOOKUP_SINGLE,
    PERMISSIONS.LOOKUP_RAW_VIEW,
    PERMISSIONS.BULK_UPLOAD,
    PERMISSIONS.BULK_MANAGE,
    PERMISSIONS.HISTORY_VIEW,
    PERMISSIONS.HISTORY_DELETE,
    PERMISSIONS.CONTACTS_VIEW,
    PERMISSIONS.CONTACTS_EDIT,
    PERMISSIONS.ANALYTICS_VIEW,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.AUTOMATION_VIEW,
    PERMISSIONS.AUTOMATION_MANAGE,
    PERMISSIONS.NOTIFICATIONS_VIEW,
    PERMISSIONS.API_USAGE_VIEW,
    PERMISSIONS.USERS_MANAGE,
    PERMISSIONS.AUDIT_LOGS_VIEW,
  ],
  MANAGER: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.LOOKUP_SINGLE,
    PERMISSIONS.BULK_UPLOAD,
    PERMISSIONS.BULK_MANAGE,
    PERMISSIONS.HISTORY_VIEW,
    PERMISSIONS.CONTACTS_VIEW,
    PERMISSIONS.CONTACTS_EDIT,
    PERMISSIONS.ANALYTICS_VIEW,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.AUTOMATION_VIEW,
    PERMISSIONS.NOTIFICATIONS_VIEW,
    PERMISSIONS.API_USAGE_VIEW,
  ],
  EMPLOYEE: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.LOOKUP_SINGLE,
    PERMISSIONS.BULK_UPLOAD,
    PERMISSIONS.HISTORY_VIEW,
    PERMISSIONS.CONTACTS_VIEW,
    PERMISSIONS.CONTACTS_EDIT,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.NOTIFICATIONS_VIEW,
  ],
  VIEWER: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.HISTORY_VIEW,
    PERMISSIONS.CONTACTS_VIEW,
    PERMISSIONS.ANALYTICS_VIEW,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.NOTIFICATIONS_VIEW,
  ],
};

export function hasPermission(role: RoleName, permission: PermissionKey): boolean {
  const list = ROLE_PERMISSIONS[role] || [];
  return list.includes(permission);
}

export function isSuperAdmin(role: RoleName): boolean {
  return role === "SUPER_ADMIN";
}

export function canAccessAgency(
  userRole: RoleName,
  userAgencyId: string | null,
  targetAgencyId: string | null
): boolean {
  if (userRole === "SUPER_ADMIN") return true;
  if (!userAgencyId || !targetAgencyId) return false;
  return userAgencyId === targetAgencyId;
}
