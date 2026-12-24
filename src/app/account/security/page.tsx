"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck, LogOut } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/utils";
import { useAuth, useToast } from "@/components/providers";

export default function SecurityPage() {
  const { toast } = useToast();
  const { logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const { data } = useQuery({
    queryKey: ["account-sessions"],
    queryFn: async () => {
      const res = await fetch("/api/account/profile", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CHANGE_PASSWORD", currentPassword, newPassword }),
      });
      const d = await res.json();
      if (res.ok) {
        toast({ type: "success", title: "Password updated" });
        setCurrentPassword("");
        setNewPassword("");
      } else {
        toast({ type: "error", title: "Failed", message: d.error });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleLogoutAll = async () => {
    if (!window.confirm("Revoke all active sessions and log out?")) return;
    await fetch("/api/account/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "LOGOUT_ALL_DEVICES" }),
    });
    await logout();
  };

  return (
    <AppShell>
      <PageHeader title="Security Settings" description="Update your password and manage active login sessions." />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <h2 className="text-sm font-semibold">Change Password</h2>
          </div>
          <form onSubmit={handlePasswordChange} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Current Password</label>
              <Input required type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">New Password (min 8 characters)</label>
              <Input required type="password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </div>
            <Button type="submit" loading={saving}>Update Password</Button>
          </form>
        </Card>

        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Active Sessions</h2>
            <Button variant="danger" size="sm" onClick={() => void handleLogoutAll()}>
              <LogOut className="w-3.5 h-3.5" /> Logout All Devices
            </Button>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] text-xs">
            {(data?.sessions || []).map((s: Record<string, unknown>) => (
              <div key={String(s.id)} className="py-2.5">
                <p className="font-medium text-[var(--text-primary)] truncate">{String(s.user_agent || "Browser Session")}</p>
                <p className="text-[var(--text-secondary)]">IP: {String(s.ip_address || "local")} · Created {formatDateTime(String(s.created_at))}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
