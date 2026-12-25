"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, Input, Modal, PageHeader, Select } from "@/components/ui/primitives";
import { ROLE_LABELS, type RoleName } from "@/lib/rbac";
import { formatDateTime, getStatusBadgeClass } from "@/lib/utils";
import { useToast } from "@/components/providers";

export default function UsersPage() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ fullName: "", email: "", password: "", role: "EMPLOYEE", phone: "" });

  const { data, refetch } = useQuery({
    queryKey: ["admin-users"],
    queryFn: async () => {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const d = await res.json();
    if (res.ok) {
      toast({ type: "success", title: "User created" });
      setOpen(false);
      setForm({ fullName: "", email: "", password: "", role: "EMPLOYEE", phone: "" });
      void refetch();
    } else {
      toast({ type: "error", title: "Failed", message: d.error });
    }
  };

  const toggleStatus = async (id: string, current: string) => {
    const next = current === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: next }),
    });
    toast({ type: "success", title: `User ${next.toLowerCase()}` });
    void refetch();
  };

  return (
    <AppShell>
      <PageHeader
        title="Users & Roles"
        description="Manage platform users with backend-enforced role-based access control."
        actions={
          <Button size="sm" onClick={() => setOpen(true)}>
            <UserPlus className="w-4 h-4" /> Invite / Add User
          </Button>
        }
      />

      <Card className="overflow-hidden">
        {/* Mobile APK User Cards */}
        <div className="md:hidden divide-y divide-[var(--border-subtle)]">
          {(data?.users || []).map((u: Record<string, unknown>) => (
            <div key={String(u.id)} className="p-4 flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{String(u.full_name)}</p>
                <p className="text-xs text-[var(--text-secondary)] truncate">{String(u.email)}</p>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">{ROLE_LABELS[u.role as RoleName] || String(u.role)}</Badge>
                  <Badge className={getStatusBadgeClass(String(u.status))}>{String(u.status)}</Badge>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => void toggleStatus(String(u.id), String(u.status))} className="shrink-0">
                {u.status === "ACTIVE" ? "Suspend" : "Activate"}
              </Button>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-surface-muted)] text-left text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Agency</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Last Login</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(data?.users || []).map((u: Record<string, unknown>) => (
                <tr key={String(u.id)}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-[var(--text-primary)]">{String(u.full_name)}</p>
                    <p className="text-xs text-[var(--text-secondary)]">{String(u.email)}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">{ROLE_LABELS[u.role as RoleName] || String(u.role)}</td>
                  <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{String(u.agency_name || "—")}</td>
                  <td className="px-4 py-3"><Badge className={getStatusBadgeClass(String(u.status))}>{String(u.status)}</Badge></td>
                  <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{formatDateTime(u.last_login_at as string | null)}</td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="outline" size="sm" onClick={() => void toggleStatus(String(u.id), String(u.status))}>
                      {u.status === "ACTIVE" ? "Suspend" : "Activate"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Add User">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Full Name *</label>
            <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Email *</label>
            <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Initial Password (min 8 chars) *</label>
            <Input required type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Role</label>
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="EMPLOYEE">Employee</option>
              <option value="MANAGER">Manager</option>
              <option value="AGENCY_ADMIN">Agency Admin</option>
              <option value="VIEWER">Viewer</option>
              <option value="SUPER_ADMIN">Super Admin</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Create User</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
