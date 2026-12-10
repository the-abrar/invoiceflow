// tests/layout.spec.ts
// Dev-only Playwright layout verification. Not run in CI.
//
// Verifies the absence of horizontal page overflow across viewports and
// dashboard/public pages, plus an axe accessibility check (no serious or
// critical violations).
//
// Usage: npm run test:layout   (requires a dev DATABASE_URL in .env)
import { test, expect } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import fs from "fs";
import os from "os";

import "dotenv/config";
import { db } from "../src/lib/db";

const EMAIL = "test-layout@example.com";
const PASSWORD = "Test1234";
const ORG_NAME = "Layout Test Org";
const ORG_SLUG = "layout-test-org";

const SCREEN_DIR = fs.mkdtempSync(pathJoin(os.tmpdir(), "invoiceflow-layout-"));
fs.mkdirSync(SCREEN_DIR, { recursive: true });

function pathJoin(a: string, b: string): string {
  return a.replace(/\/+$/, "") + "/" + b;
}

const VIEWPORTS = [375, 768, 950, 1280, 1564, 1920];

// Every dashboard page plus the public invoice page.
const DASHBOARD_PAGES: Array<{ label: string; href: string }> = [
  { label: "overview", href: "" },
  { label: "invoices", href: "invoices" },
  { label: "invoices/new", href: "invoices/new" },
  { label: "clients", href: "clients" },
  { label: "clients/new", href: "clients/new" },
  { label: "team", href: "team" },
  { label: "billing", href: "billing" },
  { label: "settings", href: "settings" },
];

// Tailwind: lg:w-64 sidebar (256px), wrapper lg:px-8 (32px); below lg wrapper px-4 (16px).
function expectedContentLeft(width: number): number {
  return width >= 1024 ? 256 + 32 : 16;
}

test.beforeAll(async () => {
  // Idempotent seed: remove any previous test user/orgs, then create a fresh one.
  const existing = await db.user.findUnique({
    where: { email: EMAIL },
    include: { memberships: { include: { org: true } } },
  });
  if (existing) {
    for (const m of existing.memberships) {
      await db.organization.delete({ where: { id: m.org.id } }).catch(() => {});
    }
    await db.user.delete({ where: { id: existing.id } }).catch(() => {});
  }
  const bcryptModule = await import("bcryptjs");
  const bcrypt = bcryptModule.default;
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = await db.user.create({
    data: { email: EMAIL, name: "Layout Test", passwordHash },
  });
  const org = await db.organization.create({
    data: { name: ORG_NAME, slug: ORG_SLUG, defaultCurrency: "GBP" },
  });
  await db.membership.create({
    data: { userId: user.id, orgId: org.id, role: "OWNER" },
  });

  const client = await db.client.create({
    data: { orgId: org.id, name: "Layout Client", email: "layout-client@example.com" },
  });
  const now = new Date();

  // A SENT invoice (with a publicId for the public page) and a DRAFT invoice.
  const sentInvoice = await db.invoice.create({
    data: {
      orgId: org.id,
      clientId: client.id,
      number: 1,
      status: "SENT",
      currency: "GBP",
      vatBps: 2000,
      issueDate: now,
      dueDate: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 14)),
      items: { create: [{ description: "Consulting", quantity: 1, unitAmount: 1000, position: 0 }] },
    },
  });
  const draftInvoice = await db.invoice.create({
    data: {
      orgId: org.id,
      clientId: client.id,
      number: 2,
      status: "DRAFT",
      currency: "USD",
      vatBps: 0,
      issueDate: now,
      dueDate: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 30)),
      items: { create: [{ description: "Hosting", quantity: 2, unitAmount: 500, position: 0 }] },
    },
  });

  console.log(`Seeded layout org ${org.id} slug ${org.slug} sentInvoice ${sentInvoice.id} draftInvoice ${draftInvoice.id}`);
});

test("layout across viewports and pages (no double sidebar offset, no horizontal overflow)", async ({ page }) => {
  // Log in via the UI; the org already exists so /dashboard redirects to /dashboard/<slug>.
  await page.goto("/login");
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(
    (url) => Boolean(url.pathname.match(/^\/dashboard\/[^/]+($|\/)/)),
    { timeout: 15000 },
  );

  const match = page.url().match(/\/dashboard\/([^/]+)(\/|$)/);
  const orgSlug = match ? match[1] : ORG_SLUG;

  const results: Array<{
    width: number;
    page: string;
    pass: boolean;
    h1Left: number | null;
    expectedLeft: number;
    scrollWidth: number;
    innerWidth: number;
    axeViolations: number;
  }> = [];

  for (const width of VIEWPORTS) {
    for (const pageDef of DASHBOARD_PAGES) {
      const href = pageDef.href ? `${pageDef.href}` : "";
      const url = `/dashboard/${orgSlug}/${href}`.replace(/\/+$/, "");
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      const h1Count = await page.locator("h1").count();

      const expectedLeft = expectedContentLeft(width);
      if (h1Count === 0) {
        results.push({ width, page: pageDef.label, pass: false, h1Left: null, expectedLeft, scrollWidth: 0, innerWidth: width, axeViolations: -1 });
        continue;
      }
      await page.waitForSelector("h1", { state: "visible", timeout: 10000 });

      if (pageDef.label === "overview") {
        await expect(page.getByText("Revenue, last 12 months")).toBeVisible();
      }

      const result = await page.evaluate(() => {
        const h1 = document.querySelector("h1");
        const h1Left = h1 ? Math.round(h1.getBoundingClientRect().x) : null;
        const scrollWidth = document.documentElement.scrollWidth;
        const innerWidth = window.innerWidth;
        const horizontalOverflow = scrollWidth > innerWidth + 2;

        return { h1Left, scrollWidth, innerWidth, horizontalOverflow };
      });

      const leftOk = result.h1Left != null && Math.abs(result.h1Left - expectedLeft) <= 16;
      const scrollOk = !result.horizontalOverflow;
      const pass = leftOk && scrollOk;

      // Axe check at the widest desktop viewport only (keeps the run fast).
      let axeViolations = 0;
      if (width === 1280) {
        const axeResults = await new AxeBuilder({ page }).analyze();
        const serious = axeResults.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        axeViolations = serious.length;
      }

      results.push({
        width,
        page: pageDef.label,
        pass: pass && axeViolations === 0,
        h1Left: result.h1Left,
        expectedLeft,
        scrollWidth: result.scrollWidth,
        innerWidth: result.innerWidth,
        axeViolations,
      });

      const fileName = `layout-w${width}-${pageDef.label.replace(/\//g, "-")}.png`;
      await page.screenshot({ path: `${SCREEN_DIR}/${fileName}`, fullPage: true });
    }
  }

  // Print a PASS/FAIL table.
  const header = `w       page          pass  h1Left expected scrollWidth innerWidth     axe`;
  console.log(header);
  console.log("-".repeat(header.length));
  for (const r of results) {
    console.log(
      `${String(r.width).padEnd(7)} ${r.page.padEnd(15)} ${String(r.pass).padEnd(5)} ${String(r.h1Left).padEnd(8)} ${String(r.expectedLeft).padEnd(8)} ${String(r.scrollWidth).padEnd(10)} ${String(r.innerWidth).padEnd(10)} ${r.axeViolations}`,
    );
  }

  const failures = results.filter((r) => !r.pass);
  expect(failures).toEqual([]);
});

test("public invoice page renders without overflow", async ({ page }) => {
  // Create a fresh org + SENT invoice with a publicId for the public page.
  const bcryptModule = await import("bcryptjs");
  const bcrypt = bcryptModule.default;
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const user = await db.user.create({
    data: { email: `layout-public-${Date.now()}@example.com`, name: "Public Layout", passwordHash },
  });
  const org = await db.organization.create({
    data: { name: "Public Layout Org", slug: `public-layout-org-${Date.now() % 10000}`, defaultCurrency: "GBP" },
  });
  await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
  const client = await db.client.create({ data: { orgId: org.id, name: "Public Client", email: mkEmail() } });
  const invoice = await db.invoice.create({
    data: {
      orgId: org.id,
      clientId: client.id,
      number: 7,
      status: "SENT",
      currency: "GBP",
      vatBps: 0,
      issueDate: new Date(),
      dueDate: new Date(Date.now() + 86400000),
      items: { create: [{ description: "Public line", quantity: 1, unitAmount: 1000, position: 0 }] },
    },
    select: { id: true, publicId: true },
  });

  for (const width of VIEWPORTS) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/invoice/${invoice.publicId}`);
    await page.waitForLoadState("networkidle");
    await page.waitForSelector("h1", { state: "visible", timeout: 10000 });

    const result = await page.evaluate(() => {
      const scrollWidth = document.documentElement.scrollWidth;
      const innerWidth = window.innerWidth;
      const horizontalOverflow = scrollWidth > innerWidth + 2;
      return { scrollWidth, innerWidth, horizontalOverflow };
    });

    expect(result.horizontalOverflow).toBe(false);

    if (width === 1280) {
      const axeResults = await new AxeBuilder({ page }).analyze();
      const serious = axeResults.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious).toEqual([]);
    }
  }

  await db.invoice.delete({ where: { id: invoice.id } }).catch(() => {});
  await db.client.delete({ where: { id: client.id } }).catch(() => {});
  await db.organization.delete({ where: { id: org.id } }).catch(() => {});
  await db.user.delete({ where: { id: user.id } }).catch(() => {});
});

test("public routes return 200 with no client errors (regression: middleware NextAuth() crash)", async ({ page }) => {
  let consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });

  const assertHealthy = async (url: string) => {
    const before = consoleErrors.length;
    const res = await page.goto(url);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Something went wrong" })).not.toBeVisible();
    const newErrors = consoleErrors.slice(before);
    consoleErrors = [];
    expect(newErrors).toEqual([]);
  };

  await assertHealthy("/");
  await assertHealthy("/login");
  await assertHealthy("/register");

  // One dashboard page: requires an authenticated session.
  await page.goto("/login");
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => Boolean(url.pathname.match(/^\/dashboard\/[^/]+($|\/)/)), { timeout: 15000 });

  const res = await page.goto("/dashboard");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Something went wrong" })).not.toBeVisible();
  expect(consoleErrors).toEqual([]);
});

function mkEmail(): string {
  return `layout-public-${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
}

test.afterAll(async () => {
  // Best-effort cleanup of the fake test user and the org they created.
  try {
    const user = await db.user.findUnique({
      where: { email: EMAIL },
      include: { memberships: { include: { org: true } } },
    });
    if (user) {
      for (const m of user.memberships) {
        await db.organization.delete({ where: { id: m.org.id } }).catch(() => {});
      }
      await db.user.delete({ where: { id: user.id } }).catch(() => {});
    }
    console.log(`Cleaned up test user ${EMAIL}`);
  } catch (error) {
    console.log(`Cleanup skipped: ${error instanceof Error ? error.message : String(error)}`);
  }
});
