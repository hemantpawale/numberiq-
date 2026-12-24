"use client";

import React from "react";
import { ExternalLink, BookOpen, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Card, PageHeader } from "@/components/ui/primitives";

export default function SupportPage() {
  const docs = [
    { label: "Datayuge Operator Detection V4 Docs", url: "https://datayuge.com/docs/operator-detection-v4/" },
    { label: "Datayuge Operator Detection V1 Docs", url: "https://datayuge.com/docs/operator-detection-v1/" },
    { label: "Operator Lookup API Overview", url: "https://datayuge.com/products/operator-lookup-api/" },
    { label: "MNP Lookup Information", url: "https://datayuge.com/mnp-lookup/" },
    { label: "HLR Lookup API (Future Module)", url: "https://datayuge.com/products/hlr-lookup-api/" },
  ];

  return (
    <AppShell>
      <PageHeader title="Help & Support" description="Official Datayuge API references, formatting rules, and capability guidelines." />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#2563EB]" />
            <h2 className="text-sm font-semibold">Official Datayuge References</h2>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {docs.map((d) => (
              <a
                key={d.url}
                href={d.url}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 flex items-center justify-between text-xs text-[#2563EB] hover:underline"
              >
                <span>{d.label}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ))}
          </div>
        </Card>

        <Card className="p-6 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
            <h2 className="text-sm font-semibold">Important Capability Restrictions</h2>
          </div>
          <ul className="list-disc pl-5 text-xs text-[var(--text-secondary)] space-y-2 leading-relaxed">
            <li>Operator lookup identifies the telecom operator and registered circle; it does <strong>not</strong> prove an active SIM or live reachability.</li>
            <li>Prepaid/postpaid status, subscriber name, identity, and ownership are not inferred when omitted by the API.</li>
            <li>Telecom circle represents the registered telecom licensing zone, never a person&apos;s live physical location.</li>
            <li>Demo Mode responses are clearly labeled and strictly separated from Live Datayuge API calls.</li>
            <li>Supported Indian formats: <code>+91XXXXXXXXXX</code>, <code>91XXXXXXXXXX</code>, <code>0XXXXXXXXXX</code>, and 10-digit numbers starting with 6–9.</li>
          </ul>
        </Card>
      </div>
    </AppShell>
  );
}
