"use client";

import React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { formatDateTime, getStatusBadgeClass } from "@/lib/utils";
import { useToast } from "@/components/providers";

export default function NotificationsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["notifications-list"],
    queryFn: async () => {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const markAllRead = async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "MARK_ALL_READ" }),
    });
    toast({ type: "success", title: "All notifications marked as read" });
    void refetch();
    void qc.invalidateQueries({ queryKey: ["notifications-badge"] });
  };

  const clearRead = async () => {
    await fetch("/api/notifications", { method: "DELETE" });
    void refetch();
    void qc.invalidateQueries({ queryKey: ["notifications-badge"] });
  };

  const notifications = (data?.notifications || []) as Record<string, unknown>[];

  return (
    <AppShell>
      <PageHeader
        title="Notifications"
        description="Real-time alerts for verification jobs, reports, API configuration, and quota thresholds."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void markAllRead()}>
              <CheckCheck className="w-4 h-4" /> Mark All Read
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void clearRead()}>
              <Trash2 className="w-4 h-4" /> Clear Read
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden divide-y divide-[var(--border-subtle)]">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-[var(--text-secondary)]">Loading notifications…</div>
        ) : notifications.length === 0 ? (
          <EmptyState icon={<Bell className="w-6 h-6" />} title="All caught up" description="No notifications at the moment." />
        ) : (
          notifications.map((n) => (
            <div
              key={String(n.id)}
              className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                !n.is_read ? "bg-blue-50/40 dark:bg-blue-950/20" : ""
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge className={getStatusBadgeClass(String(n.type))}>{String(n.type)}</Badge>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{String(n.title)}</p>
                  {!n.is_read && <span className="w-2 h-2 rounded-full bg-[#2563EB]" />}
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1">{String(n.message)}</p>
                <p className="text-[11px] text-[var(--text-secondary)] mt-1">{formatDateTime(String(n.created_at))}</p>
              </div>
              {Boolean(n.link_url) && (
                <Link href={String(n.link_url)}>
                  <Button variant="outline" size="sm">Open</Button>
                </Link>
              )}
            </div>
          ))
        )}
      </Card>
    </AppShell>
  );
}
