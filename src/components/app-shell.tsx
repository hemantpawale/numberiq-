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
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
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
  const [fabOpen, setFabOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");

  useEffect(() => {
    setFabOpen(false);
  }, [pathname]);

  const routeTitles: Record<string, string> = {
    "/": "NumberIQ",
    "/lookup": "Single Lookup",
    "/bulk": "Bulk Verification",
    "/jobs": "Verification Jobs",
    "/history": "Verification History",
    "/contacts": "Contacts",
    "/analytics": "Analytics",
    "/reports": "Reports & Exports",
    "/automation": "Automation",
    "/notifications": "Notifications",
    "/menu": "Menu",
    "/admin/api-config": "API Configuration",
    "/admin/api-control": "API Control Center",
    "/admin/api-usage": "API Usage",
    "/admin/users": "Users & Roles",
    "/admin/agencies": "Agencies",
    "/admin/audit-logs": "Audit Logs",
    "/admin/settings": "System Settings",
    "/account/profile": "My Profile",
    "/account/security": "Security",
    "/support": "Help & Support",
  };
  const mobileTitle = routeTitles[pathname] || "NumberIQ";
  const isHomeRoute = pathname === "/";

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
    { label: "API Control Center", href: "/admin/api-control", icon: <ShieldCheck className="w-4 h-4" />, permission: PERMISSIONS.API_CONFIG_MANAGE },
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

      {/* Main Content Area */}
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 transition-[margin] duration-200",
          collapsed ? "lg:ml-16" : "lg:ml-64"
        )}
      >
        {/* Sticky Top Navbar (Compact Native Mobile Header on < lg, full toolbar on lg+) */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {/* Mobile Contextual Back Button or Brand Logo */}
            {isHomeRoute ? (
              <Link href="/" className="flex lg:hidden items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#2563EB] flex items-center justify-center shrink-0 shadow-sm">
                  <Radio className="w-4 h-4 text-white" />
                </div>
                <span className="text-[15px] font-bold tracking-tight text-[var(--text-primary)] truncate">
                  NumberIQ
                </span>
              </Link>
            ) : (
              <div className="flex lg:hidden items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => router.back()}
                  className="w-10 h-10 -ml-1.5 rounded-xl flex items-center justify-center text-[var(--text-primary)] active:bg-[var(--bg-surface-muted)] cursor-pointer shrink-0"
                  aria-label="Go back"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
                  {mobileTitle}
                </span>
              </div>
            )}

            <form onSubmit={handleGlobalSearch} className="hidden lg:flex items-center relative max-w-xs w-full">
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

        {/* Mobile Lookup Native Bottom Sheet */}
        <div
          className={cn(
            "lg:hidden fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 pt-3 pb-[calc(5.25rem+env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(15,23,42,0.18)] transition-transform duration-250 ease-out",
            fabOpen ? "translate-y-0" : "translate-y-full pointer-events-none"
          )}
          role="dialog"
          aria-label="Lookup quick actions"
        >
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mx-auto mb-4" />
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] px-1 mb-2.5">
            New Lookup
          </p>
          <div className="space-y-2">
            {hasPerm(PERMISSIONS.LOOKUP_SINGLE) && (
              <Link
                href="/lookup"
                onClick={() => setFabOpen(false)}
                className="flex items-center gap-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 min-h-[60px] active:scale-[0.98] transition-all"
              >
                <span className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#2563EB] flex items-center justify-center shrink-0">
                  <Search className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] leading-tight">
                    Single Lookup
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Verify one mobile number instantly
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              </Link>
            )}
            {hasPerm(PERMISSIONS.BULK_UPLOAD) && (
              <Link
                href="/bulk"
                onClick={() => setFabOpen(false)}
                className="flex items-center gap-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 min-h-[60px] active:scale-[0.98] transition-all"
              >
                <span className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#16A34A] flex items-center justify-center shrink-0">
                  <Upload className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] leading-tight">
                    Bulk Lookup
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Upload Excel or CSV spreadsheet
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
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

            <Link
              href="/menu"
              onClick={() => setFabOpen(false)}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors active:scale-95",
                pathname.startsWith("/menu") ||
                  pathname.startsWith("/admin") ||
                  pathname.startsWith("/account") ||
                  pathname.startsWith("/support") ||
                  pathname.startsWith("/contacts") ||
                  pathname.startsWith("/analytics") ||
                  pathname.startsWith("/reports") ||
                  pathname.startsWith("/automation") ||
                  pathname.startsWith("/notifications")
                  ? "text-[#2563EB]"
                  : "text-[var(--text-secondary)]"
              )}
            >
              <Menu className="w-5 h-5" />
              <span
                className={cn(
                  "text-[10px] leading-none",
                  pathname.startsWith("/menu") ? "font-semibold" : "font-medium"
                )}
              >
                Menu
              </span>
            </Link>
          </div>
        </nav>
      </div>
    </div>
  );
}
