"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search, Trash2, Contact } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, Input, Modal, PageHeader, Select } from "@/components/ui/primitives";
import { SUPPORTED_OPERATORS } from "@/lib/phone";
import { formatDateTime, formatIndianDisplay, getOperatorBadgeClass, getStatusBadgeClass } from "@/lib/utils";
import { useToast } from "@/components/providers";

export default function ContactsPage() {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [operator, setOperator] = useState("");
  const [openAdd, setOpenAdd] = useState(false);
  const [form, setForm] = useState({ fullName: "", mobileNumber: "", customerRef: "", notes: "" });

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["contacts", search, operator],
    queryFn: async () => {
      const p = new URLSearchParams({
        ...(search ? { search } : {}),
        ...(operator ? { operator } : {}),
      });
      const res = await fetch(`/api/contacts?${p.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const d = await res.json();
    if (res.ok) {
      toast({ type: "success", title: d.merged ? "Existing contact updated" : "Contact added" });
      setOpenAdd(false);
      setForm({ fullName: "", mobileNumber: "", customerRef: "", notes: "" });
      void refetch();
    } else {
      toast({ type: "error", title: "Failed", message: d.error });
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this contact?")) return;
    await fetch(`/api/contacts?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    toast({ type: "success", title: "Contact deleted" });
    void refetch();
  };

  const contacts = (data?.contacts || []) as Record<string, unknown>[];

  return (
    <AppShell>
      <PageHeader
        title="Contact Database"
        description="Centralized agency-isolated contacts with automatic mobile normalization and duplicate merging."
        actions={
          <Button size="sm" onClick={() => setOpenAdd(true)}>
            <Plus className="w-4 h-4" /> Add Contact
          </Button>
        }
      />

      <Card className="p-4 mb-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-3" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by mobile number, name, or reference…"
            className="pl-9"
          />
        </div>
        <Select value={operator} onChange={(e) => setOperator(e.target.value)} className="sm:w-52">
          <option value="">All Operators</option>
          {SUPPORTED_OPERATORS.map((op) => <option key={op} value={op}>{op}</option>)}
        </Select>
      </Card>

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-[var(--text-secondary)]">Loading contacts…</div>
        ) : contacts.length === 0 ? (
          <EmptyState
            icon={<Contact className="w-6 h-6" />}
            title="No contacts stored yet"
            description="Save numbers from Single Lookup or add them manually to build your verified contact database."
            action={<Button size="sm" onClick={() => setOpenAdd(true)}>Add First Contact</Button>}
          />
        ) : (
          <>
          {/* Mobile APK-Style Contact Cards */}
          <div className="md:hidden divide-y divide-[var(--border-subtle)]">
            {contacts.map((c) => (
              <div key={String(c.id)} className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {String(c.full_name || "Unnamed")}
                  </p>
                  <p className="text-xs font-mono text-[var(--text-primary)]">
                    {formatIndianDisplay(String(c.normalized_number))}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {c.current_operator ? (
                      <Badge className={getOperatorBadgeClass(String(c.current_operator))}>
                        {String(c.current_operator)}
                      </Badge>
                    ) : (
                      <Badge className="bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                        Not verified
                      </Badge>
                    )}
                    <Badge className={getStatusBadgeClass(String(c.last_verification_status))}>
                      {String(c.last_verification_status)}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {String(c.telecom_circle || "Not Available")} · {formatDateTime(c.last_verified_at as string | null)}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => void handleDelete(String(c.id))} aria-label="Delete contact">
                  <Trash2 className="w-4 h-4 text-red-600" />
                </Button>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-surface-muted)] text-left text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Name / Ref</th>
                  <th className="px-4 py-3 font-medium">Mobile Number</th>
                  <th className="px-4 py-3 font-medium">Operator</th>
                  <th className="px-4 py-3 font-medium">Circle</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Last Verified</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {contacts.map((c) => (
                  <tr key={String(c.id)} className="hover:bg-[var(--bg-surface-muted)]/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-[var(--text-primary)]">{String(c.full_name || "Unnamed")}</p>
                      {Boolean(c.customer_ref) && <p className="text-[11px] font-mono text-[var(--text-secondary)]">{String(c.customer_ref)}</p>}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{formatIndianDisplay(String(c.normalized_number))}</td>
                    <td className="px-4 py-3">
                      {c.current_operator ? (
                        <Badge className={getOperatorBadgeClass(String(c.current_operator))}>{String(c.current_operator)}</Badge>
                      ) : <span className="text-xs text-[var(--text-secondary)]">Not verified</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{String(c.telecom_circle || "Not Available")}</td>
                    <td className="px-4 py-3">
                      <Badge className={getStatusBadgeClass(String(c.last_verification_status))}>{String(c.last_verification_status)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{formatDateTime(c.last_verified_at as string | null)}</td>
                    <td className="px-4 py-3 text-right">
                      <Button variant="ghost" size="sm" onClick={() => void handleDelete(String(c.id))}>
                        <Trash2 className="w-3.5 h-3.5 text-red-600" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      <Modal open={openAdd} onClose={() => setOpenAdd(false)} title="Add Contact">
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Mobile Number *</label>
            <Input required value={form.mobileNumber} onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })} placeholder="+91 98765 43210" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Full Name</label>
            <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Customer name" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Customer Reference</label>
            <Input value={form.customerRef} onChange={(e) => setForm({ ...form, customerRef: e.target.value })} placeholder="CRM ID" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional notes" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpenAdd(false)}>Cancel</Button>
            <Button type="submit">Save Contact</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
