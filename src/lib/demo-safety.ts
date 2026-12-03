// src/lib/demo-safety.ts
// Demo safety helpers. Enforced server-side; never only in the UI.

export function isDemoOrg(org: { isDemo: boolean }): boolean {
  return org.isDemo === true;
}

export interface DemoDisabledResult {
  ok: false;
  error: "DEMO_DISABLED";
  message: string;
}

export function assertNotDemo(org: { isDemo: boolean }, feature: string): DemoDisabledResult | null {
  if (org.isDemo === true) {
    return { ok: false, error: "DEMO_DISABLED", message: `Billing is disabled in the demo (${feature}).` };
  }
  return null;
}

export const DEMO_DISABLED_MESSAGE = "Billing is disabled in the demo.";
