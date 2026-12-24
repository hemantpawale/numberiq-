"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play, Plus, Workflow } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, Input, Modal, PageHeader, Select } from "@/components/ui/primitives";
import { formatDateTime, getStatusBadgeClass } from "@/lib/utils";
import { useToast } from "@/components/providers";

export default function AutomationPage() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    description: "",
    ruleType: "STALE_REVERIFY",
    schedule: "WEEKLY",
    budgetLimit: 500,
  });

  const { data, refetch } = useQuery({
    queryKey: ["automation-rules"],
    queryFn: async () => {
      const res = await fetch("/api/automation", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const toggleRule = async (id: string, current: boolean) => {
    await fetch("/api/automation", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isEnabled: !current }),
    });
    toast({ type: "success", title: !current ? "Rule enabled" : "Rule paused" });
    void refetch();
  };

  const runNow = async (id: string) => {
    await fetch("/api/automation", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "RUN_NOW" }),
    });
    toast({ type: "success", title: "Automation check executed" });
    void refetch();
  };

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/automation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, budgetLimit: Number(form.budgetLimit) }),
    });
    if (res.ok) {
      toast({ type: "success", title: "Automation rule created" });
      setOpen(false);
      setForm({ name: "", description: "", ruleType: "STALE_REVERIFY", schedule: "WEEKLY", budgetLimit: 500 });
      void refetch();
    }
  };

  const rules = (data?.rules || []) as Record<string, unknown>[];
  const runs = (data?.runs || []) as Record<string, unknown>[];

  return (
    <AppShell>
      <PageHeader
        title="Automation Center"
        description="Configure scheduled reverifications, quota alerts, and automated reporting policies."
        actions={
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="w-4 h-4" /> New Rule
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
        {rules.length === 0 ? (
          <Card className="lg:col-span-2 p-8">
            <EmptyState icon={<Workflow className="w-6 h-6" />} title="No automation rules" description="Create a rule to automate periodic reverification or quota alerts." />
          </Card>
        ) : rules.map((r) => {
          const enabled = Boolean(r.is_enabled);
          return (
            <Card key={String(r.id)} className="p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">{String(r.name)}</h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">{String(r.description || r.rule_type)}</p>
                  </div>
                  <Badge className={enabled ? getStatusBadgeClass("ACTIVE") : getStatusBadgeClass("PAUSED")}>
                    {enabled ? "Enabled" : "Paused"}
                  </Badge>
                </div>
                <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-[var(--text-secondary)]">
                  <span>Schedule: <strong>{String(r.schedule)}</strong></span>
                  <span>Budget: <strong>{Number(r.budget_limit || 0)} req</strong></span>
                  <span>Last Run: <strong>{formatDateTime(r.last_run_at as string | null)}</strong></span>
                </div>
              </div>
              <div className="flex gap-2 pt-3 border-t border-[var(--border-subtle)]">
                <Button variant="outline" size="sm" onClick={() => void toggleRule(String(r.id), enabled)}>
                  {enabled ? "Pause" : "Enable"}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void runNow(String(r.id))}>
                  <Play className="w-3.5 h-3.5" /> Run Now
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
          <h2 className="text-sm font-semibold">Recent Automation Runs</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[var(--bg-surface-muted)] text-left text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Rule</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Summary</th>
                <th className="px-4 py-2.5 font-medium">Executed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {runs.length === 0 ? (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-[var(--text-secondary)]">No runs executed yet.</td></tr>
              ) : runs.map((run) => (
                <tr key={String(run.id)}>
                  <td className="px-4 py-2.5 font-medium">{String(run.rule_name)}</td>
                  <td className="px-4 py-2.5"><Badge className={getStatusBadgeClass(String(run.status))}>{String(run.status)}</Badge></td>
                  <td className="px-4 py-2.5 text-[var(--text-secondary)]">{String(run.summary || "—")}</td>
                  <td className="px-4 py-2.5 text-[var(--text-secondary)] whitespace-nowrap">{formatDateTime(String(run.started_at))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Automation Rule">
        <form onSubmit={createRule} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Rule Name *</label>
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Rule Type</label>
              <Select value={form.ruleType} onChange={(e) => setForm({ ...form, ruleType: e.target.value })}>
                <option value="STALE_REVERIFY">Reverify Stale Contacts</option>
                <option value="QUOTA_ALERT">Quota Alert</option>
                <option value="AUTO_REPORT">Scheduled Report</option>
                <option value="FAILURE_ALERT">Failure Alert</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Schedule</label>
              <Select value={form.schedule} onChange={(e) => setForm({ ...form, schedule: e.target.value })}>
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
                <option value="ON_UPLOAD">On Upload</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Budget Limit (requests per run)</label>
            <Input type="number" min={0} value={form.budgetLimit} onChange={(e) => setForm({ ...form, budgetLimit: Number(e.target.value) })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Create Rule</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
