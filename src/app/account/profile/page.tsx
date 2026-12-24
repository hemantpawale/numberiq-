"use client";

import React, { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { useAuth, useToast } from "@/components/providers";
import { ROLE_LABELS } from "@/lib/rbac";

export default function ProfilePage() {
  const { user, refreshAuth } = useAuth();
  const { toast } = useToast();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone || "");
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, phone }),
      });
      if (res.ok) {
        toast({ type: "success", title: "Profile updated" });
        void refreshAuth();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <PageHeader title="My Profile" description="Manage your personal account information." />
      <Card className="p-6 max-w-xl">
        <div className="flex items-center gap-3 pb-5 mb-5 border-b border-[var(--border-subtle)]">
          <div className="w-12 h-12 rounded-full bg-[#07192E] text-white flex items-center justify-center font-bold">
            {user?.fullName.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <p className="font-semibold text-[var(--text-primary)]">{user?.fullName}</p>
            <p className="text-xs text-[var(--text-secondary)]">{user?.email}</p>
            {user && <Badge className="mt-1 bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">{ROLE_LABELS[user.role]}</Badge>}
          </div>
        </div>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Full Name</label>
            <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Phone Number</label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Agency</label>
            <Input disabled value={user?.agencyName || "Platform HQ"} />
          </div>
          <Button type="submit" loading={saving}>
            <Save className="w-4 h-4" /> Save Changes
          </Button>
        </form>
      </Card>
    </AppShell>
  );
}
