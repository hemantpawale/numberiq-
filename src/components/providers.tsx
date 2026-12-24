"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import type { RoleName } from "@/lib/rbac";

export interface ClientUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: RoleName;
  agencyId: string | null;
  agencyName: string | null;
  status: string;
  twoFactorEnabled?: boolean;
  lastLoginAt?: string | null;
}

export interface ModeInfo {
  demoMode: boolean;
  isEnabled: boolean;
  apiVersion: string;
  providerName: string;
  label?: string;
}

interface AuthContextValue {
  user: ClientUser | null;
  permissions: string[];
  mode: ModeInfo;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  hasPerm: (perm: string) => boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface ToastItem {
  id: string;
  type: "success" | "error" | "info";
  title: string;
  message?: string;
}

interface ToastContextValue {
  toast: (item: Omit<ToastItem, "id">) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

interface ThemeContextValue {
  dark: boolean;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside Providers");
  return ctx;
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside Providers");
  return ctx;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside Providers");
  return ctx;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const [user, setUser] = useState<ClientUser | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [mode, setMode] = useState<ModeInfo>({
    demoMode: true,
    isEnabled: false,
    apiVersion: "V4",
    providerName: "datayuge",
  });
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dark, setDark] = useState(false);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setPermissions(data.permissions || []);
        if (data.mode) setMode(data.mode);
      } else {
        setUser(null);
        setPermissions([]);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
    const saved = typeof window !== "undefined" ? window.localStorage.getItem("numberiq_theme") : null;
    if (saved === "dark") {
      setDark(true);
      document.documentElement.classList.add("dark");
    }
  }, [refreshAuth]);

  const toggleTheme = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.classList.add("dark");
        window.localStorage.setItem("numberiq_theme", "dark");
      } else {
        document.documentElement.classList.remove("dark");
        window.localStorage.setItem("numberiq_theme", "light");
      }
      return next;
    });
  }, []);

  const toast = useCallback((item: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...item, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const hasPerm = useCallback(
    (perm: string) => permissions.includes(perm),
    [permissions]
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setPermissions([]);
    queryClient.clear();
    window.location.href = "/login";
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeContext.Provider value={{ dark, toggleTheme }}>
        <ToastContext.Provider value={{ toast }}>
          <AuthContext.Provider value={{ user, permissions, mode, loading, refreshAuth, hasPerm, logout }}>
            {children}
            {/* Toast viewport */}
            <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
              {toasts.map((t) => (
                <div
                  key={t.id}
                  role="status"
                  className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-lg text-sm"
                >
                  {t.type === "success" && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />}
                  {t.type === "error" && <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />}
                  {t.type === "info" && <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />}
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-[var(--text-primary)]">{t.title}</p>
                    {t.message && <p className="text-xs text-[var(--text-secondary)] mt-0.5">{t.message}</p>}
                  </div>
                  <button
                    onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                    className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    aria-label="Dismiss notification"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </AuthContext.Provider>
        </ToastContext.Provider>
      </ThemeContext.Provider>
    </QueryClientProvider>
  );
}
