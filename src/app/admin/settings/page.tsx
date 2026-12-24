"use client";

import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";

export default function SystemSettingsPage() {
  const { toast } = useToast();
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const { data, refetch } = useQuery({
    queryKey: ["system-settings"],
    queryFn: async () => {
      const res = await fetch("/api/admin/settings", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  useEffect(() => {
    if (!data?.settings) return;
    const map: Record<string, string> = {};
    for (const s of data.settings) {
      map[s.key] = JSON.parse(s.value_json);
    }
    setValues(map);
  }, [data]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updates = Object.entries(values).map(([key, val]) => ({
        key,
        value: key.includes("days") || key.includes("hours") || key.includes("pct") ? Number(val) : val,
      }));
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: updates }),
      });
      if (res.ok) {
        toast({ type: "success", title: "System settings saved" });
        void refetch();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="System Settings"
        description="Configure platform defaults, data retention policy, caching window, and quota thresholds."
      />
      <Card className="p-6 max-w-2xl space-y-4">
        {(data?.settings || []).map((s: Record<string, unknown>) => (
          <div key={String(s.key)}>
            <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
              {String(s.key).replace(/_/g, " ").toUpperCase()}
            </label>
            <Input
              value={String(values[String(s.key)] ?? "")}
              onChange={(e) => setValues((prev) => ({ ...prev, [String(s.key)]: e.target.value }))}
            />
            <p className="text-[11px] text-[var(--text-secondary)] mt-1">{String(s.description || "")}</p>
          </div>
        ))}
        <div className="pt-3">
          <Button onClick={() => void handleSave()} loading={saving}>
            <Save className="w-4 h-4" /> Save Settings
          </Button>
        </div>
      </Card>
    </AppShell>
  );
}
