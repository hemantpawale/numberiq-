"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, Radio, ShieldCheck, User, Building2 } from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { useAuth, useToast } from "@/components/providers";

export default function LoginPage() {
  const router = useRouter();
  const { refreshAuth } = useAuth();
  const { toast } = useToast();

  const [tab, setTab] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [agencyName, setAgencyName] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = tab === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        tab === "login"
          ? { email, password, rememberMe }
          : { fullName, email, password, agencyName: agencyName || undefined };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        return;
      }

      await refreshAuth();
      toast({
        type: "success",
        title: tab === "login" ? "Welcome back" : "Account created",
        message: "Redirecting to your NumberIQ dashboard.",
      });
      router.push("/");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--bg-canvas)]">
      {/* Left Brand Panel */}
      <div className="hidden lg:flex lg:w-1/2 bg-[#07192E] text-white p-12 flex-col justify-between relative overflow-hidden">
        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#2563EB] flex items-center justify-center">
              <Radio className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-xl font-bold tracking-tight">NumberIQ</p>
              <p className="text-xs text-slate-400">Mobile Number Intelligence</p>
            </div>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight mt-16 leading-snug max-w-md">
            Enterprise-grade Indian mobile operator & circle verification at scale.
          </h1>
          <p className="text-slate-300 mt-4 text-sm leading-relaxed max-w-md">
            Built on the official Datayuge Operator Lookup API (V4 & V1). Perform single lookups, clean bulk spreadsheets, track MNP-aware operator changes, and automate reporting with full agency isolation.
          </p>
        </div>

        <div className="relative z-10 grid grid-cols-2 gap-4 pt-8 border-t border-white/10">
          <div>
            <p className="text-xs font-semibold text-blue-300">Official Adapter</p>
            <p className="text-sm text-slate-200 mt-1">Datayuge V4 & V1</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-blue-300">Security & RBAC</p>
            <p className="text-sm text-slate-200 mt-1">Agency-Isolated Roles</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-blue-300">Bulk Engine</p>
            <p className="text-sm text-slate-200 mt-1">XLSX, CSV, TXT & SSE</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-blue-300">Strict Accuracy</p>
            <p className="text-sm text-slate-200 mt-1">Demo vs Live Separated</p>
          </div>
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="flex lg:hidden items-center gap-2.5 mb-8 justify-center">
            <div className="w-9 h-9 rounded-xl bg-[#2563EB] flex items-center justify-center">
              <Radio className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight text-[var(--text-primary)] leading-none">NumberIQ</p>
              <p className="text-[11px] text-[var(--text-secondary)]">Mobile Intelligence</p>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-sm">
            <div className="flex rounded-lg bg-[var(--bg-surface-muted)] p-1 mb-6">
              <button
                type="button"
                onClick={() => { setTab("login"); setError(null); }}
                className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === "login"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setTab("register"); setError(null); }}
                className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === "register"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Create Account
              </button>
            </div>

            <h2 className="text-xl font-semibold text-[var(--text-primary)]">
              {tab === "login" ? "Sign in to NumberIQ" : "Create your workspace account"}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 mb-5">
              {tab === "login"
                ? "Enter your credentials to access mobile verification intelligence."
                : "Register a new agency workspace or team account."}
            </p>

            {error && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/50 dark:border-red-900 px-3 py-2.5 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {tab === "register" && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Aarav Sharma"
                        className="pl-10 sm:pl-10"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                      Agency / Organization Name (optional)
                    </label>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Input
                        value={agencyName}
                        onChange={(e) => setAgencyName(e.target.value)}
                        placeholder="Leave blank to join default workspace"
                        className="pl-10 sm:pl-10"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    required
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="pl-10 sm:pl-10"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    required
                    type={showPass ? "text" : "password"}
                    autoComplete={tab === "login" ? "current-password" : "new-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={tab === "login" ? "Enter your password" : "Minimum 8 characters"}
                    className="pl-10 sm:pl-10 pr-10 sm:pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    aria-label={showPass ? "Hide password" : "Show password"}
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {tab === "login" && (
                <div className="flex items-center justify-between text-xs">
                  <label className="flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-[var(--border-subtle)] accent-[#2563EB]"
                    />
                    Remember me (30 days)
                  </label>
                </div>
              )}

              <Button type="submit" loading={submitting} className="w-full h-10">
                {tab === "login" ? "Sign In" : "Create Account"}
              </Button>
            </form>

            <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] flex items-start gap-2 text-[11px] text-[var(--text-secondary)]">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <p>
                Sessions use encrypted HTTP-only cookies with backend RBAC enforcement and automatic lockout protection after repeated failed attempts.
              </p>
            </div>
          </div>

          <p className="text-center text-xs text-[var(--text-secondary)] mt-4">
            Local dev setup uses <code className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)]">INITIAL_ADMIN_EMAIL</code> (default <code className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)]">admin@numberiq.local</code>).
          </p>
        </div>
      </div>
    </div>
  );
}
