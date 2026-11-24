// src/lib/rate-limiter.ts
// Simple in-memory sliding-window rate limiter keyed by identifier.
// Intended for login/register server actions. Production should use Redis/Upstash.

interface WindowEntry {
  count: number;
  resetAt: number;
}

const windows = new Map<string, WindowEntry>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export function rateLimit(identifier: string): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const entry = windows.get(identifier);

  if (!entry || now >= entry.resetAt) {
    windows.set(identifier, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, remaining: MAX_ATTEMPTS - 1, resetAt: now + WINDOW_MS };
  }

  if (entry.count >= MAX_ATTEMPTS) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt };
  }

  entry.count += 1;
  return { allowed: true, remaining: MAX_ATTEMPTS - entry.count, resetAt: entry.resetAt };
}

export function rateLimitKey(ip: string | null, email: string): string {
  const normalizedEmail = email.toLowerCase().trim();
  return `rl:${ip ?? "unknown"}:${normalizedEmail}`;
}

export { MAX_ATTEMPTS, WINDOW_MS };
