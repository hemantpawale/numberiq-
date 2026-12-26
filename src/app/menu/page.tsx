"use client";

import React from "react";
import Link from "next/link";
import {
  ChevronRight,
  LayoutDashboard,
  Search,
  Upload,
  ListChecks,
  History,
  Contact,
  BarChart3,
  FileSpreadsheet,
  Workflow,
  Bell,
  KeyRound,
  Gauge,
  Users,
  Building2,
  ScrollText,
  Settings,
  UserCircle,
  ShieldCheck,
  HelpCircle,
  LogOut,
  Moon,
  Sun,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/primitives";
import { useAuth, useTheme } from "@/components/providers";
import { PERMISSIONS, ROLE_LABELS } from "@/lib/rbac";
import { cn } from "@/lib/utils";

interface MenuRow {
  label: string;
  subtitle?: string;
  href: string;
  icon: React.ReactNode;
  iconBg: string;
  permission?: string;
}

export default function MobileMenuPage() {
  const { user, mode, hasPerm, logout } = useAuth();
  const { dark, toggleTheme } = useTheme();

  const generalItems: MenuRow[] = [
    {
      label: "Dashboard",
      href: "/",
      icon: <LayoutDashboard className="w-[18px] h-[18px]" />,
      iconBg: "bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400",
      permission: PERMISSIONS.DASHBOARD_VIEW,
    },
    {
      label: "Single Lookup",
      href: "/lookup",
      icon: <Search className="w-[18px] h-[18px]" />,
      iconBg: "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400",
      permission: PERMISSIONS.LOOKUP_SINGLE,
    },
    {
      label: "Bulk Verification",
      href: "/bulk",
      icon: <Upload className="w-[18px] h-[18px]" />,
      iconBg: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400",
      permission: PERMISSIONS.BULK_UPLOAD,
    },
    {
      label: "Verification Jobs",
      href: "/jobs",
      icon: <ListChecks className="w-[18px] h-[18px]" />,
      iconBg: "bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-400",
      permission: PERMISSIONS.HISTORY_VIEW,
    },
    {
      label: "Verification History",
      href: "/history",
      icon: <History className="w-[18px] h-[18px]" />,
      iconBg: "bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400",
      permission: PERMISSIONS.HISTORY_VIEW,
    },
    {
      label: "Contact Database",
      href: "/contacts",
      icon: <Contact className="w-[18px] h-[18px]" />,
      iconBg: "bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400",
      permission: PERMISSIONS.CONTACTS_VIEW,
    },
    {
      label: "Operator Analytics",
      href: "/analytics",
      icon: <BarChart3 className="w-[18px] h-[18px]" />,
      iconBg: "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400",
      permission: PERMISSIONS.ANALYTICS_VIEW,
    },
    {
      label: "Reports & Exports",
      href: "/reports",
      icon: <FileSpreadsheet className="w-[18px] h-[18px]" />,
      iconBg: "bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400",
      permission: PERMISSIONS.REPORTS_VIEW,
    },
    {
      label: "Automation",
      href: "/automation",
      icon: <Workflow className="w-[18px] h-[18px]" />,
      iconBg: "bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400",
      permission: PERMISSIONS.AUTOMATION_VIEW,
    },
    {
      label: "Notifications",
      href: "/notifications",
      icon: <Bell className="w-[18px] h-[18px]" />,
      iconBg: "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400",
      permission: PERMISSIONS.NOTIFICATIONS_VIEW,
    },
  ].filter((i) => !i.permission || hasPerm(i.permission));

  const adminItems: MenuRow[] = [
    {
      label: "API Configuration",
      href: "/admin/api-config",
      icon: <KeyRound className="w-[18px] h-[18px]" />,
      iconBg: "bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400",
      permission: PERMISSIONS.API_CONFIG_MANAGE,
    },
    {
      label: "API Control Center",
      href: "/admin/api-control",
      icon: <ShieldCheck className="w-[18px] h-[18px]" />,
      iconBg: "bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400",
      permission: PERMISSIONS.API_CONFIG_MANAGE,
    },
    {
      label: "API Usage",
      href: "/admin/api-usage",
      icon: <Gauge className="w-[18px] h-[18px]" />,
      iconBg: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400",
      permission: PERMISSIONS.API_USAGE_VIEW,
    },
    {
      label: "Users & Roles",
      href: "/admin/users",
      icon: <Users className="w-[18px] h-[18px]" />,
      iconBg: "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400",
      permission: PERMISSIONS.USERS_MANAGE,
    },
    {
      label: "Agencies",
      href: "/admin/agencies",
      icon: <Building2 className="w-[18px] h-[18px]" />,
      iconBg: "bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400",
      permission: PERMISSIONS.AGENCIES_MANAGE,
    },
    {
      label: "Audit Logs",
      href: "/admin/audit-logs",
      icon: <ScrollText className="w-[18px] h-[18px]" />,
      iconBg: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
      permission: PERMISSIONS.AUDIT_LOGS_VIEW,
    },
    {
      label: "System Settings",
      href: "/admin/settings",
      icon: <Settings className="w-[18px] h-[18px]" />,
      iconBg: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
      permission: PERMISSIONS.SETTINGS_MANAGE,
    },
  ].filter((i) => !i.permission || hasPerm(i.permission));

  const settingsItems: MenuRow[] = [
    {
      label: "My Profile",
      href: "/account/profile",
      icon: <UserCircle className="w-[18px] h-[18px]" />,
      iconBg: "bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400",
    },
    {
      label: "Security Settings",
      href: "/account/security",
      icon: <ShieldCheck className="w-[18px] h-[18px]" />,
      iconBg: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400",
    },
    {
      label: "Help & Support",
      href: "/support",
      icon: <HelpCircle className="w-[18px] h-[18px]" />,
      iconBg: "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400",
    },
  ];

  const renderSection = (title: string, items: MenuRow[]) => {
    if (items.length === 0) return null;
    return (
      <section className="space-y-1.5">
        <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {title}
        </p>
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)] overflow-hidden">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center justify-between gap-3 px-3.5 min-h-[50px] hover:bg-[var(--bg-surface-muted)]/60 active:bg-[var(--bg-surface-muted)] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className={cn("w-8 h-8 rounded-xl flex items-center justify-center shrink-0", item.iconBg)}>
                  {item.icon}
                </span>
                <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                  {item.label}
                </span>
              </div>
              <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
            </Link>
          ))}
        </div>
      </section>
    );
  };

  const initials = (user?.fullName || "U")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <AppShell>
      <div className="max-w-lg mx-auto space-y-5 pb-4">
        {/* Compact Native Profile Card */}
        <Link
          href="/account/profile"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 active:bg-[var(--bg-surface-muted)] transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#07192E] text-white flex items-center justify-center text-sm font-bold shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {user?.fullName}
              </p>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {user?.email}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                {user && (
                  <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800 text-[10px] px-2 py-0">
                    {ROLE_LABELS[user.role] || user.role}
                  </Badge>
                )}
                {user?.role === "SUPER_ADMIN" && (
                  <Badge
                    className={cn(
                      "text-[10px] px-2 py-0",
                      mode.demoMode
                        ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                        : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                    )}
                  >
                    {mode.label || (mode.demoMode ? "Demo Mode" : "Live")}
                  </Badge>
                )}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
        </Link>

        {/* Native Appearance Row */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 min-h-[50px] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 flex items-center justify-center">
              {dark ? <Moon className="w-[18px] h-[18px]" /> : <Sun className="w-[18px] h-[18px]" />}
            </span>
            <span className="text-[14px] font-medium text-[var(--text-primary)]">
              {dark ? "Dark Mode" : "Light Mode"}
            </span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle dark mode"
            className={cn(
              "w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer",
              dark ? "bg-[#2563EB]" : "bg-slate-300"
            )}
          >
            <span
              className={cn(
                "block w-5 h-5 rounded-full bg-white shadow transition-transform",
                dark ? "translate-x-5" : "translate-x-0"
              )}
            />
          </button>
        </div>

        {renderSection("General", generalItems)}
        {renderSection("Administration", adminItems)}
        {renderSection("Settings", settingsItems)}

        <button
          type="button"
          onClick={() => void logout()}
          className="w-full min-h-[48px] rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-[#DC2626] dark:text-red-400 text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </AppShell>
  );
}
