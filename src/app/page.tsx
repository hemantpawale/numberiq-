"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Search,
  Upload,
  FileSpreadsheet,
  KeyRound,
  Activity,
  CheckCircle2,
  XCircle,
  Copy,
  Clock,
  Zap,
  Server,
  Layers,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  AreaChart,
  Area,
  Legend,
} from "recharts";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui/primitives";
import {
  formatDateTime,
  formatIndianDisplay,
  formatNumber,
  getOperatorBadgeClass,
  getOperatorColor,
  getStatusBadgeClass,
} from "@/lib/utils";
import { useAuth } from "@/components/providers";
import { PERMISSIONS } from "@/lib/rbac";

export default function DashboardPage() {
  const { hasPerm } = useAuth();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["dashboard-overview"],
    queryFn: async () => {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load dashboard metrics");
      return res.json();
    },
    refetchInterval: 20_000,
  });

  const kpis = data?.kpis;
  const apiStatus = data?.apiStatus;
  const charts = data?.charts;

  const kpiCards = [
    { label: "Total Uploaded", value: formatNumber(kpis?.totalUploaded), icon: <Layers className="w-4 h-4 text-blue-600" /> },
    { label: "Total Verified", value: formatNumber(kpis?.totalVerified), icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" /> },
    { label: "Invalid Numbers", value: formatNumber(kpis?.invalidNumbers), icon: <AlertTriangle className="w-4 h-4 text-amber-600" /> },
    { label: "Duplicates Skipped", value: formatNumber(kpis?.duplicateNumbers), icon: <Copy className="w-4 h-4 text-slate-600" /> },
    { label: "Successful Lookups", value: formatNumber(kpis?.successfulLookups), icon: <Zap className="w-4 h-4 text-emerald-600" /> },
    { label: "Failed Lookups", value: formatNumber(kpis?.failedLookups), icon: <XCircle className="w-4 h-4 text-red-600" /> },
    { label: "Pending Lookups", value: formatNumber(kpis?.pendingLookups), icon: <Clock className="w-4 h-4 text-amber-600" /> },
    { label: "Today's API Usage", value: `${formatNumber(kpis?.todayApiUsage)} / ${formatNumber(apiStatus?.dailyLimit)}`, icon: <Activity className="w-4 h-4 text-blue-600" /> },
    { label: "Active Jobs", value: formatNumber(kpis?.activeJobs), icon: <Upload className="w-4 h-4 text-blue-600" /> },
    {
      label: "API Connection",
      value: apiStatus?.mode === "LIVE" ? (apiStatus?.healthStatus === "CONNECTED" ? "Connected" : apiStatus?.healthStatus) : "Demo Mode",
      icon: <Server className="w-4 h-4 text-emerald-600" />,
      badge: true,
    },
  ];

  return (
    <AppShell>
      <PageHeader
        title="Dashboard"
        description="Real-time mobile number intelligence, operator insights, and verification activity."
        actions={
          <>
            {hasPerm(PERMISSIONS.LOOKUP_SINGLE) && (
              <Link href="/lookup">
                <Button size="sm">
                  <Search className="w-4 h-4" />
                  Verify Number
                </Button>
              </Link>
            )}
            {hasPerm(PERMISSIONS.BULK_UPLOAD) && (
              <Link href="/bulk">
                <Button variant="secondary" size="sm">
                  <Upload className="w-4 h-4" />
                  Upload Excel
                </Button>
              </Link>
            )}
            {hasPerm(PERMISSIONS.REPORTS_VIEW) && (
              <Link href="/reports">
                <Button variant="outline" size="sm">
                  <FileSpreadsheet className="w-4 h-4" />
                  Reports
                </Button>
              </Link>
            )}
            {hasPerm(PERMISSIONS.API_CONFIG_MANAGE) && (
              <Link href="/admin/api-config">
                <Button variant="outline" size="sm">
                  <KeyRound className="w-4 h-4" />
                  Configure API
                </Button>
              </Link>
            )}
          </>
        }
      />

      {error ? (
        <Card className="p-6">
          <EmptyState
            icon={<AlertTriangle className="w-6 h-6 text-red-500" />}
            title="Unable to load dashboard"
            description="Could not fetch real-time metrics from the database."
            action={<Button onClick={() => void refetch()}>Retry</Button>}
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {/* 10 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {isLoading
              ? Array.from({ length: 10 }).map((_, i) => (
                  <Skeleton key={i} className="h-24" />
                ))
              : kpiCards.map((card) => (
                  <Card key={card.label} className="p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)] truncate">
                        {card.label}
                      </span>
                      {card.icon}
                    </div>
                    <div className="mt-2">
                      {card.badge ? (
                        <Badge className={getStatusBadgeClass(apiStatus?.mode === "LIVE" ? apiStatus?.healthStatus : "DEMO")}>
                          {card.value}
                        </Badge>
                      ) : (
                        <p className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--text-primary)] truncate">
                          {card.value}
                        </p>
                      )}
                    </div>
                  </Card>
                ))}
          </div>

          {/* Charts Row 1 */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* 7-day trend */}
            <Card className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Daily Verification Trend
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">Last 7 days activity breakdown</p>
                </div>
              </div>
              <div className="h-64 w-full">
                {isLoading ? (
                  <Skeleton className="h-full w-full" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={charts?.dailyTrend || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748B" }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Area type="monotone" dataKey="success" name="Verified" stroke="#16A34A" fill="#16A34A" fillOpacity={0.15} />
                      <Area type="monotone" dataKey="cached" name="Cached" stroke="#2563EB" fill="#2563EB" fillOpacity={0.15} />
                      <Area type="monotone" dataKey="failed" name="Failed / Invalid" stroke="#DC2626" fill="#DC2626" fillOpacity={0.1} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            {/* Operator Donut */}
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Operator Distribution</h2>
              <p className="text-xs text-[var(--text-secondary)] mb-4">Vodafone & Idea merged into Vi</p>
              <div className="h-64 w-full">
                {isLoading ? (
                  <Skeleton className="h-full w-full" />
                ) : (charts?.operators || []).length === 0 ? (
                  <EmptyState
                    icon={<Search className="w-5 h-5" />}
                    title="No verifications yet"
                    description="Verify a number or upload a spreadsheet to see operator distribution."
                  />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={charts.operators}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={82}
                        paddingAngle={2}
                      >
                        {charts.operators.map((entry: { name: string }) => (
                          <Cell key={entry.name} fill={getOperatorColor(entry.name)} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>
          </div>

          {/* Charts Row 2 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Telecom Circle Distribution</h2>
              <p className="text-xs text-[var(--text-secondary)] mb-4">Top registered telecom circles (not live user location)</p>
              <div className="h-60 w-full">
                {(charts?.circles || []).length === 0 ? (
                  <EmptyState
                    icon={<Activity className="w-5 h-5" />}
                    title="No circle data yet"
                    description="Telecom circle metrics appear after successful lookups."
                  />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={charts.circles} layout="vertical" margin={{ left: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} />
                      <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 10, fill: "#64748B" }} />
                      <Tooltip />
                      <Bar dataKey="value" name="Numbers" fill="#2563EB" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Success vs Failure Comparison</h2>
              <p className="text-xs text-[var(--text-secondary)] mb-4">Verification outcome distribution</p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts?.comparison || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#64748B" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} />
                    <Tooltip />
                    <Bar dataKey="value" name="Records" radius={[6, 6, 0, 0]}>
                      {(charts?.comparison || []).map((entry: { name: string }) => (
                        <Cell
                          key={entry.name}
                          fill={
                            entry.name === "Success"
                              ? "#16A34A"
                              : entry.name === "Cached"
                                ? "#2563EB"
                                : entry.name === "Failed"
                                  ? "#DC2626"
                                  : "#D97706"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Activity & Jobs Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="lg:col-span-2 overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent Verification Activity</h2>
                <Link href="/history" className="text-xs font-medium text-[#2563EB] hover:underline flex items-center gap-1">
                  View all <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                {(data?.recentActivity || []).length === 0 ? (
                  <EmptyState
                    icon={<Search className="w-5 h-5" />}
                    title="No verifications recorded"
                    description="Start with a single mobile number lookup or upload a bulk spreadsheet."
                    action={
                      <Link href="/lookup">
                        <Button size="sm">Run First Lookup</Button>
                      </Link>
                    }
                  />
                ) : (
                  <table className="w-full text-sm">
                    <thead className="bg-[var(--bg-surface-muted)] text-left text-xs text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Mobile Number</th>
                        <th className="px-4 py-2.5 font-medium">Operator</th>
                        <th className="px-4 py-2.5 font-medium">Circle</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 font-medium">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {(data?.recentActivity || []).map((row: Record<string, unknown>) => (
                        <tr key={String(row.id)} className="hover:bg-[var(--bg-surface-muted)]/50">
                          <td className="px-4 py-2.5 font-mono text-xs text-[var(--text-primary)] whitespace-nowrap">
                            {row.normalized_number ? formatIndianDisplay(String(row.normalized_number)) : String(row.original_input)}
                          </td>
                          <td className="px-4 py-2.5">
                            {row.normalized_operator ? (
                              <Badge className={getOperatorBadgeClass(String(row.normalized_operator))}>
                                {String(row.normalized_operator)}
                              </Badge>
                            ) : (
                              <span className="text-xs text-[var(--text-secondary)]">—</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                            {String(row.telecom_circle || "Not Available")}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge className={getStatusBadgeClass(String(row.status))}>
                              {row.is_cached ? "CACHED" : String(row.status)}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                            {formatDateTime(String(row.created_at))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent Bulk Jobs</h2>
                <Link href="/jobs" className="text-xs font-medium text-[#2563EB] hover:underline flex items-center gap-1">
                  Manage <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                {(data?.recentJobs || []).length === 0 ? (
                  <EmptyState
                    icon={<Upload className="w-5 h-5" />}
                    title="No bulk jobs yet"
                    description="Upload an Excel or CSV file to process thousands of numbers automatically."
                  />
                ) : (
                  (data?.recentJobs || []).map((j: Record<string, unknown>) => {
                    const total = Math.max(1, Number(j.total_records || 0));
                    const processed = Number(j.processed_records || 0);
                    const pct = j.status === "COMPLETED" ? 100 : Math.min(99, Math.round((processed / total) * 100));
                    return (
                      <div key={String(j.id)} className="px-4 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {String(j.name)}
                          </p>
                          <Badge className={getStatusBadgeClass(String(j.status))}>
                            {String(j.status)}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                          {j.job_code as string} · {formatNumber(processed)} / {formatNumber(Number(j.total_records || 0))} records
                        </p>
                        <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface-muted)] mt-2 overflow-hidden">
                          <div className="h-full bg-[#2563EB] transition-all" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </AppShell>
  );
}
