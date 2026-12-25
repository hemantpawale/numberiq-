"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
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
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  Radio,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth, useTheme } from "./providers";
import { PERMISSIONS, ROLE_LABELS } from "@/lib/rbac";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  permission?: string;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, mode, loading, hasPerm, logout } = useAuth();
  const { dark, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");

  useEffect(() => {
    setFabOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  const { data: notifData } = useQuery({
    queryKey: ["notifications-badge"],
    queryFn: async () => {
      const res = await fetch("/api/notifications");
      if (!res.ok) return { unreadCount: 0 };
      return res.json();
    },
    enabled: Boolean(user),
    refetchInterval: 30000,
  });

  const mainNav: NavItem[] = [
    { label: "Dashboard", href: "/", icon: <LayoutDashboard className="w-4 h-4" />, permission: PERMISSIONS.DASHBOARD_VIEW },
    { label: "Single Lookup", href: "/lookup", icon: <Search className="w-4 h-4" />, permission: PERMISSIONS.LOOKUP_SINGLE },
    { label: "Bulk Verification", href: "/bulk", icon: <Upload className="w-4 h-4" />, permission: PERMISSIONS.BULK_UPLOAD },
    { label: "Verification Jobs", href: "/jobs", icon: <ListChecks className="w-4 h-4" />, permission: PERMISSIONS.HISTORY_VIEW },
    { label: "Verification History", href: "/history", icon: <History className="w-4 h-4" />, permission: PERMISSIONS.HISTORY_VIEW },
    { label: "Contact Database", href: "/contacts", icon: <Contact className="w-4 h-4" />, permission: PERMISSIONS.CONTACTS_VIEW },
    { label: "Operator Analytics", href: "/analytics", icon: <BarChart3 className="w-4 h-4" />, permission: PERMISSIONS.ANALYTICS_VIEW },
    { label: "Reports & Exports", href: "/reports", icon: <FileSpreadsheet className="w-4 h-4" />, permission: PERMISSIONS.REPORTS_VIEW },
    { label: "Automation", href: "/automation", icon: <Workflow className="w-4 h-4" />, permission: PERMISSIONS.AUTOMATION_VIEW },
    { label: "Notifications", href: "/notifications", icon: <Bell className="w-4 h-4" />, permission: PERMISSIONS.NOTIFICATIONS_VIEW },
  ].filter((item) => !item.permission || hasPerm(item.permission));

  const adminNav: NavItem[] = [
    { label: "API Configuration", href: "/admin/api-config", icon: <KeyRound className="w-4 h-4" />, permission: PERMISSIONS.API_CONFIG_MANAGE },
    { label: "API Usage", href: "/admin/api-usage", icon: <Gauge className="w-4 h-4" />, permission: PERMISSIONS.API_USAGE_VIEW },
    { label: "Users & Roles", href: "/admin/users", icon: <Users className="w-4 h-4" />, permission: PERMISSIONS.USERS_MANAGE },
    { label: "Agencies", href: "/admin/agencies", icon: <Building2 className="w-4 h-4" />, permission: PERMISSIONS.AGENCIES_MANAGE },
    { label: "Audit Logs", href: "/admin/audit-logs", icon: <ScrollText className="w-4 h-4" />, permission: PERMISSIONS.AUDIT_LOGS_VIEW },
    { label: "System Settings", href: "/admin/settings", icon: <Settings className="w-4 h-4" />, permission: PERMISSIONS.SETTINGS_MANAGE },
  ].filter((item) => !item.permission || hasPerm(item.permission));

  const accountNav: NavItem[] = [
    { label: "My Profile", href: "/account/profile", icon: <UserCircle className="w-4 h-4" /> },
    { label: "Security Settings", href: "/account/security", icon: <ShieldCheck className="w-4 h-4" /> },
    { label: "Help & Support", href: "/support", icon: <HelpCircle className="w-4 h-4" /> },
  ];

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    router.push(`/history?search=${encodeURIComponent(globalSearch.trim())}`);
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#07192E] flex items-center justify-center text-white font-bold">
            NIQ
          </div>
          <p className="text-sm text-[var(--text-secondary)]">Loading NumberIQ workspace…</p>
        </div>
      </div>
    );
  }

  const renderNavSection = (title: string, items: NavItem[]) => {
    if (items.length === 0) return null;
    return (
      <div className="mb-4">
        {!collapsed && (
          <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {title}
          </p>
        )}
        <nav className="space-y-0.5 px-2">
          {items.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-[#2563EB] text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/10 hover:text-white",
                  collapsed && "justify-center px-2"
                )}
              >
                <span className="shrink-0">{item.icon}</span>
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>
      </div>
    );
  };

  const unreadCount = Number(notifData?.unreadCount || 0);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#07192E] text-white">
      {/* Brand */}
      <div className={cn("h-16 flex items-center border-b border-white/10 px-4 shrink-0", collapsed && "justify-center px-2")}>
        <Link href="/" className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4 text-white" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight leading-none">NumberIQ</p>
              <p className="text-[10px] text-slate-400 mt-0.5 truncate">Mobile Intelligence</p>
            </div>
          )}
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="ml-auto lg:hidden p-1 text-slate-300 hover:text-white"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Links */}
      <div className="flex-1 overflow-y-auto py-4">
        {renderNavSection("Main Navigation", mainNav)}
        {renderNavSection("Administration", adminNav)}
        {renderNavSection("Account", accountNav)}
      </div>

      {/* Footer Logout + Collapse */}
      <div className="border-t border-white/10 p-2 shrink-0 space-y-1">
        <button
          onClick={() => void logout()}
          className={cn(
            "w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-slate-300 hover:bg-red-500/20 hover:text-red-200 transition-colors cursor-pointer",
            collapsed && "justify-center px-2"
          )}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex w-full items-center justify-center gap-2 rounded-lg py-1.5 text-xs text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <><ChevronLeft className="w-4 h-4" /><span>Collapse</span></>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Fixed Full-Height Sidebar (zero gap at any scroll position) */}
      <aside
        className={cn(
          "hidden lg:block fixed inset-y-0 left-0 h-screen transition-[width] duration-200 z-30",
          collapsed ? "w-16" : "w-64"
        )}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Native App Menu Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[82vw] max-w-[300px] h-full shadow-2xl rounded-r-2xl overflow-hidden bg-[#07192E] flex flex-col">
            {/* Native Profile Header inside Mobile App Menu */}
            <div className="p-4 pt-5 pb-4 bg-white/[0.04] border-b border-white/10">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[#2563EB] text-white flex items-center justify-center text-sm font-bold shrink-0 shadow-md">
                    {user.fullName
                      .split(" ")
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{user.fullName}</p>
                    <p className="text-[11px] text-slate-300 truncate">{user.email}</p>
                    <span className="inline-block mt-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-blue-200">
                      {ROLE_LABELS[user.role] || user.role}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                  aria-label="Close app menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="mt-3 flex items-center justify-between rounded-xl bg-white/[0.06] px-3 py-2 text-[11px] text-slate-200">
                {user.role === "SUPER_ADMIN" ? (
                  <span className="flex items-center gap-1.5 font-medium">
                    <span
                      className={cn(
                        "w-2 h-2 rounded-full",
                        mode.demoMode ? "bg-amber-400" : !mode.isEnabled ? "bg-slate-400" : "bg-emerald-400"
                      )}
                    />
                    {mode.label || (mode.demoMode ? "Demo Mode" : `Live · ${mode.providerName}`)}
                  </span>
                ) : (
                  <span className="text-slate-300 font-medium">Appearance</span>
                )}
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex items-center gap-1 text-blue-200 font-medium cursor-pointer"
                >
                  {dark ? <><Sun className="w-3.5 h-3.5" /> Light</> : <><Moon className="w-3.5 h-3.5" /> Dark</>}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-3">
              {renderNavSection("Main Navigation", mainNav)}
              {renderNavSection("Administration", adminNav)}
              {renderNavSection("Account", accountNav)}
            </div>

            <div className="p-3 border-t border-white/10 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <button
                onClick={() => void logout()}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-200 py-2.5 text-sm font-medium transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 transition-[margin] duration-200",
          collapsed ? "lg:ml-16" : "lg:ml-64"
        )}
      >
        {/* Sticky Top Navbar */}
        <header className="sticky top-0 z-20 h-16 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <Link href="/" className="flex lg:hidden items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#2563EB] flex items-center justify-center shrink-0 shadow-sm">
                <Radio className="w-3.5 h-3.5 text-white" />
              </div>
              <span className="text-sm font-bold tracking-tight text-[var(--text-primary)] truncate">
                NumberIQ
              </span>
            </Link>

            <form onSubmit={handleGlobalSearch} className="hidden sm:flex items-center relative max-w-xs w-full">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search mobile number or ref…"
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#2563EB] focus:outline-none"
              />
            </form>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Dynamic Active Provider Status Badge (Super Admin only) */}
            {user.role === "SUPER_ADMIN" && (
              <Link
                href="/admin/api-config"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                  mode.demoMode
                    ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                    : !mode.isEnabled
                      ? "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    mode.demoMode
                      ? "bg-amber-500"
                      : !mode.isEnabled
                        ? "bg-slate-400"
                        : "bg-emerald-500"
                  )}
                />
                <span className="hidden sm:inline">
                  {mode.label ||
                    (mode.demoMode
                      ? "Demo Mode"
                      : mode.providerName === "way2api"
                        ? "Way2API · Live"
                        : `Datayuge · ${mode.apiVersion}`)}
                </span>
                <span className="sm:hidden">
                  {mode.demoMode ? "Demo" : mode.providerName === "way2api" ? "Way2API" : "Live"}
                </span>
              </Link>
            )}

            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              aria-label="Toggle color theme"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <Link
              href="/notifications"
              className="relative p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-semibold flex items-center justify-center">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </Link>

            <Link
              href="/account/profile"
              className="flex items-center gap-2 pl-2 border-l border-[var(--border-subtle)]"
            >
              <div className="w-8 h-8 rounded-full bg-[#07192E] text-white flex items-center justify-center text-xs font-semibold">
                {user.fullName
                  .split(" ")
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </div>
              <div className="hidden md:block text-left leading-tight">
                <p className="text-xs font-semibold text-[var(--text-primary)] max-w-[120px] truncate">
                  {user.fullName}
                </p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  {ROLE_LABELS[user.role] || user.role}
                </p>
              </div>
            </Link>
          </div>
        </header>

        {/* Demo Mode Banner */}
        {mode.demoMode && (
          <div className="bg-amber-50/90 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60 px-4 sm:px-6 py-2 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Demo Mode Active:</strong> Simulated telecom operator responses are used until your live Datayuge API key and account-specific path are configured.
            </span>
            {hasPerm(PERMISSIONS.API_CONFIG_MANAGE) && (
              <Link href="/admin/api-config" className="font-semibold underline hover:text-amber-950 dark:hover:text-amber-100">
                Configure Datayuge API →
              </Link>
            )}
          </div>
        )}

        {/* Page Container (padded bottom on mobile for native tab bar) */}
        <main className="flex-1 p-3.5 sm:p-6 pb-24 lg:pb-6 max-w-[1600px] w-full mx-auto min-w-0">
          {children}
        </main>

        {/* Mobile Lookup Floating Action Menu Backdrop */}
        {fabOpen && (
          <div
            className="lg:hidden fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[2px] transition-opacity duration-200"
            onClick={() => setFabOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Mobile Floating Lookup Action Menu */}
        <div
          className={cn(
            "lg:hidden fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-2rem)] max-w-xs transition-all duration-200 origin-bottom",
            fabOpen
              ? "opacity-100 scale-100 translate-y-0 pointer-events-auto"
              : "opacity-0 scale-95 translate-y-3 pointer-events-none"
          )}
          role="menu"
          aria-label="Lookup quick actions"
        >
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-2xl space-y-1.5">
            {hasPerm(PERMISSIONS.LOOKUP_SINGLE) && (
              <Link
                href="/lookup"
                onClick={() => setFabOpen(false)}
                className="flex items-center gap-3 rounded-xl px-3.5 py-3 hover:bg-[var(--bg-surface-muted)] active:scale-[0.98] transition-all"
              >
                <span className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#2563EB] flex items-center justify-center shrink-0">
                  <Search className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)] leading-tight">
                    Single Lookup
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Verify one mobile number
                  </p>
                </div>
              </Link>
            )}
            {hasPerm(PERMISSIONS.BULK_UPLOAD) && (
              <Link
                href="/bulk"
                onClick={() => setFabOpen(false)}
                className="flex items-center gap-3 rounded-xl px-3.5 py-3 hover:bg-[var(--bg-surface-muted)] active:scale-[0.98] transition-all"
              >
                <span className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#16A34A] flex items-center justify-center shrink-0">
                  <Upload className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)] leading-tight">
                    Bulk Lookup
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Upload Excel or CSV file
                  </p>
                </div>
              </Link>
            )}
          </div>
        </div>

        {/* Modern Native Mobile Bottom Navigation Bar with Center Elevated + FAB */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-50 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md shadow-[0_-6px_24px_rgba(15,23,42,0.08)] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 h-16 items-center px-1">
            {[
              { label: "Home", href: "/", icon: <LayoutDashboard className="w-5 h-5" /> },
              { label: "History", href: "/history", icon: <History className="w-5 h-5" /> },
            ].map((tab) => {
              const active = tab.href === "/" ? pathname === "/" : pathname.startsWith(tab.href);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  onClick={() => setFabOpen(false)}
                  className={cn(
                    "flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors active:scale-95",
                    active ? "text-[#2563EB]" : "text-[var(--text-secondary)]"
                  )}
                >
                  {tab.icon}
                  <span className={cn("text-[10px] leading-none", active ? "font-semibold" : "font-medium")}>
                    {tab.label}
                  </span>
                </Link>
              );
            })}

            {/* Center Elevated Circular + Button */}
            <div className="flex items-center justify-center -mt-7">
              <button
                type="button"
                onClick={() => setFabOpen((v) => !v)}
                aria-expanded={fabOpen}
                aria-label={fabOpen ? "Close lookup menu" : "Open lookup menu"}
                className={cn(
                  "w-14 h-14 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center border-4 border-[var(--bg-surface)] shadow-[0_8px_20px_rgba(37,99,235,0.4)] transition-all duration-200 active:scale-95 cursor-pointer",
                  fabOpen && "bg-[#07192E] hover:bg-[#0F2A4A] shadow-[0_8px_20px_rgba(7,25,46,0.4)]"
                )}
              >
                <Plus
                  className={cn(
                    "w-7 h-7 transition-transform duration-200",
                    fabOpen && "rotate-45"
                  )}
                />
              </button>
            </div>

            <Link
              href="/jobs"
              onClick={() => setFabOpen(false)}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors active:scale-95",
                pathname.startsWith("/jobs") ? "text-[#2563EB]" : "text-[var(--text-secondary)]"
              )}
            >
              <ListChecks className="w-5 h-5" />
              <span className={cn("text-[10px] leading-none", pathname.startsWith("/jobs") ? "font-semibold" : "font-medium")}>
                Jobs
              </span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                setMobileOpen(true);
              }}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors active:scale-95 cursor-pointer",
                mobileOpen ? "text-[#2563EB]" : "text-[var(--text-secondary)]"
              )}
              aria-label="Open app menu bar"
            >
              <Menu className="w-5 h-5" />
              <span className="text-[10px] font-medium leading-none">Menu</span>
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
