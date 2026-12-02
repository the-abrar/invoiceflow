// src/lib/test-email.ts
// Email matcher used by dev-cleanup-test-data to identify throwaway test
// accounts (test1@example.com, test.user@example.com, etc.).
// Pure function: no database, no env. Unit-tested in src/tests/cleanup-email.test.ts.

export const TEST_EMAIL_REGEX = /^test[0-9a-z._-]*@example\.com$/i;

export function isTestEmail(email: string): boolean {
  return TEST_EMAIL_REGEX.test(email);
}
