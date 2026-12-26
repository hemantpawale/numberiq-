/**
 * Provider Resilience Utilities
 *
 * - Per-provider circuit breakers (Way2API & Datayuge tracked independently)
 * - Exponential backoff with random jitter & Retry-After header parsing
 * - In-flight request deduplication (prevents duplicate concurrent paid calls)
 */

interface CircuitState {
  consecutiveFailures: number;
  openedAt: number;
  threshold: number;
  cooldownMs: number;
  lastErrorCode: string | null;
}

const circuits = new Map<string, CircuitState>();

function getOrCreateCircuit(providerName: string): CircuitState {
  const key = providerName.toLowerCase();
  let state = circuits.get(key);
  if (!state) {
    state = {
      consecutiveFailures: 0,
      openedAt: 0,
      threshold: 5,
      cooldownMs: 60_000,
      lastErrorCode: null,
    };
    circuits.set(key, state);
  }
  return state;
}

export function getProviderCircuitStatus(providerName: string) {
  const state = getOrCreateCircuit(providerName);
  const elapsed = Date.now() - state.openedAt;
  const isOpen = state.consecutiveFailures >= state.threshold && elapsed < state.cooldownMs;
  return {
    providerName,
    isOpen,
    consecutiveFailures: state.consecutiveFailures,
    retryAfterMs: isOpen ? Math.max(0, state.cooldownMs - elapsed) : 0,
    lastErrorCode: state.lastErrorCode,
  };
}

export function recordProviderSuccess(providerName: string) {
  const state = getOrCreateCircuit(providerName);
  state.consecutiveFailures = 0;
  state.openedAt = 0;
  state.lastErrorCode = null;
}

export function recordProviderFailure(providerName: string, errorCode?: string | null) {
  const state = getOrCreateCircuit(providerName);
  state.consecutiveFailures += 1;
  state.lastErrorCode = errorCode || null;
  if (state.consecutiveFailures >= state.threshold) {
    state.openedAt = Date.now();
  }
}

export function resetProviderCircuit(providerName: string) {
  circuits.delete(providerName.toLowerCase());
}

/**
 * Parses HTTP Retry-After header (seconds or HTTP date) into milliseconds.
 */
export function parseRetryAfterMs(headerValue: string | null | undefined): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), 120_000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), 120_000);
  }
  return null;
}

/**
 * Calculates exponential backoff delay with random jitter (0.5x–1.5x).
 */
export function calculateBackoffMs(
  attempt: number,
  options?: { baseMs?: number; maxMs?: number; retryAfterMs?: number | null; jitter?: boolean }
): number {
  const baseMs = options?.baseMs ?? 1000;
  const maxMs = options?.maxMs ?? 30_000;
  if (options?.retryAfterMs && options.retryAfterMs > 0) {
    return Math.min(options.retryAfterMs, maxMs);
  }
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  if (options?.jitter === false) return Math.round(exp);
  const factor = 0.5 + Math.random(); // 0.5 .. 1.5
  return Math.min(maxMs, Math.round(exp * factor));
}

// In-flight request deduplication map (prevents double-click / concurrent duplicate paid API calls)
declare global {
  var __numberiqInFlightMap: Map<string, Promise<unknown>> | undefined;
}

const inFlightRequests = globalThis.__numberiqInFlightMap || new Map<string, Promise<unknown>>();
globalThis.__numberiqInFlightMap = inFlightRequests;

export function getInFlightCount(): number {
  return inFlightRequests.size;
}

export async function runWithInFlightDedupe<T>(
  key: string,
  fn: () => Promise<T>
): Promise<{ result: T; deduplicated: boolean }> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) {
    const result = await existing;
    return { result, deduplicated: true };
  }
  const promise = fn();
  inFlightRequests.set(key, promise);
  try {
    const result = await promise;
    return { result, deduplicated: false };
  } finally {
    inFlightRequests.delete(key);
  }
}
