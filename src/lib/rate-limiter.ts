// src/lib/rate-limiter.ts
// Simple in-memory sliding-window rate limiter keyed by identifier.
// Intended for login/register server actions. Production should use Redis/Upstash.

interface WindowEntry {
  count: number;
  resetAt: number;
}

const windows = new Map<string, WindowEntry>();

function windowedRateLimit(
  identifier: string,
  maxAttempts: number,
  windowMs: number,
  now: number = Date.now(),
): { allowed: boolean; remaining: number; resetAt: number } {
  const entry = windows.get(identifier);

  if (!entry || now >= entry.resetAt) {
    windows.set(identifier, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxAttempts - 1, resetAt: now + windowMs };
  }

  if (entry.count >= maxAttempts) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt };
  }

  entry.count += 1;
  return { allowed: true, remaining: maxAttempts - entry.count, resetAt: entry.resetAt };
}

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export function rateLimit(identifier: string): { allowed: boolean; remaining: number; resetAt: number } {
  return windowedRateLimit(identifier, MAX_ATTEMPTS, WINDOW_MS);
}

export { windowedRateLimit };

// 30 PDF downloads per user per minute. Production should use Redis/Upstash.
export function pdfRateLimit(identifier: string, now?: number): { allowed: boolean; remaining: number; resetAt: number } {
  return windowedRateLimit(identifier, 30, 60 * 1000, now);
}

// 5 Stripe Checkout starts per user per minute.
export function checkoutRateLimit(identifier: string, now?: number): { allowed: boolean; remaining: number; resetAt: number } {
  return windowedRateLimit(identifier, 5, 60 * 1000, now);
}

// Test-only: clears all in-memory windows so each test starts from a clean slate.
export function resetRateLimiter(): void {
  windows.clear();
}

export function rateLimitKey(ip: string | null, email: string): string {
  const normalizedEmail = email.toLowerCase().trim();
  return `rl:${ip ?? "unknown"}:${normalizedEmail}`;
}

export { MAX_ATTEMPTS, WINDOW_MS };
