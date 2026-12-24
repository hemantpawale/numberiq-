"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, Input, Modal, PageHeader } from "@/components/ui/primitives";
import { formatNumber, getStatusBadgeClass } from "@/lib/utils";
import { useToast } from "@/components/providers";

export default function AgenciesPage() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", code: "", contactEmail: "", dailyRequestLimit: 5000, monthlyRequestLimit: 100000 });

  const { data, refetch } = useQuery({
    queryKey: ["admin-agencies"],
    queryFn: async () => {
      const res = await fetch("/api/admin/agencies", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/agencies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        dailyRequestLimit: Number(form.dailyRequestLimit),
        monthlyRequestLimit: Number(form.monthlyRequestLimit),
      }),
    });
    const d = await res.json();
    if (res.ok) {
      toast({ type: "success", title: "Agency created" });
      setOpen(false);
      setForm({ name: "", code: "", contactEmail: "", dailyRequestLimit: 5000, monthlyRequestLimit: 100000 });
      void refetch();
    } else {
      toast({ type: "error", title: "Failed", message: d.error });
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Agencies"
        description="Tenant-isolated agencies with independent API request limits and member rosters."
        actions={
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="w-4 h-4" /> Add Agency
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {(data?.agencies || []).map((a: Record<string, unknown>) => (
          <Card key={String(a.id)} className="p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">{String(a.name)}</h3>
                <p className="text-[11px] font-mono text-[var(--text-secondary)]">{String(a.code)}</p>
              </div>
              <Badge className={getStatusBadgeClass(String(a.status))}>{String(a.status)}</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[var(--border-subtle)]">
              <div>
                <p className="text-[var(--text-secondary)]">Members</p>
                <p className="font-semibold">{formatNumber(Number(a.member_count || 0))}</p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Lookups</p>
                <p className="font-semibold">{formatNumber(Number(a.lookup_count || 0))}</p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Daily Limit</p>
                <p className="font-semibold">{formatNumber(Number(a.daily_request_limit || 0))}</p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Monthly Limit</p>
                <p className="font-semibold">{formatNumber(Number(a.monthly_request_limit || 0))}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Agency">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Agency Name *</label>
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Agency Code</label>
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Auto-generated" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Contact Email</label>
              <Input type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Daily Limit</label>
              <Input type="number" value={form.dailyRequestLimit} onChange={(e) => setForm({ ...form, dailyRequestLimit: Number(e.target.value) })} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Monthly Limit</label>
              <Input type="number" value={form.monthlyRequestLimit} onChange={(e) => setForm({ ...form, monthlyRequestLimit: Number(e.target.value) })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Create Agency</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
