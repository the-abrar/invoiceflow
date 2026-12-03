// tests/layout.spec.ts
// Dev-only Playwright layout verification. Not run in CI.
//
// Verifies the sidebar fix (single offset, no double offset) and absence of
// horizontal page overflow across viewports and dashboard pages.
//
// Usage: npm run test:layout   (requires a dev DATABASE_URL in .env)
import { test, expect } from "@playwright/test";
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
const PAGES: Array<{ label: string; href: string }> = [
  { label: "overview", href: "" },
  { label: "invoices", href: "invoices" },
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
  // Idempotent seed: remove any previous test user/orgs, then create a fresh one
  // with a bcrypt hash that matches what the Credentials provider expects.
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

  // Seed a few PAID invoices spread across the last 12 months in two currencies
  // so the Overview chart renders bars (and currency pills) on the layout check.
  const layoutClient = await db.client.create({
        data: { orgId: org.id, name: "Layout Client", email: "layout-client@example.com" },
  });
  const nowLayout = new Date();
  for (let i = 1; i <= 8; i++) {
    await db.invoice.create({
      data: {
        orgId: org.id,
        clientId: layoutClient.id,
        number: i,
        status: "PAID",
        currency: i % 2 === 0 ? "GBP" : "USD",
        vatBps: 0,
        issueDate: new Date(Date.UTC(nowLayout.getUTCFullYear(), nowLayout.getUTCMonth() - (i % 12), 1)),
        dueDate: new Date(Date.UTC(nowLayout.getUTCFullYear(), nowLayout.getUTCMonth(), 15)),
        paidAt: new Date(Date.UTC(nowLayout.getUTCFullYear(), nowLayout.getUTCMonth() - (i % 12), 10)),
        items: { create: [{ description: "Line", quantity: 1, unitAmount: 1000, position: 0 }] },
      },
    });
  }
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
  console.log(`Organisation slug: ${orgSlug}`);

  const results: Array<{
    width: number;
    page: string;
    pass: boolean;
    h1Left: number | null;
    expectedLeft: number;
    scrollWidth: number;
    innerWidth: number;
    overflowEl: string | null;
  }> = [];

  for (const width of VIEWPORTS) {
    for (const pageDef of PAGES) {
      const href = pageDef.href ? `${pageDef.href}` : "";
      const url = `/dashboard/${orgSlug}/${href}`.replace(/\/+$/, "");
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);
      const h1Count = await page.locator("h1").count();
      console.log(`   goto ${url} -> ${page.url()} h1Count=${h1Count}`);

      const expectedLeft = expectedContentLeft(width);
      if (h1Count === 0) {
        results.push({
          width,
          page: pageDef.label,
          pass: false,
          h1Left: null,
          expectedLeft,
          scrollWidth: 0,
          innerWidth: width,
          overflowEl: "no-h1",
        });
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

        let overflowingElement: string | null = null;
        for (const el of document.querySelectorAll("*")) {
          const rect = el.getBoundingClientRect();
          if (rect.right > innerWidth + 2) {
            overflowingElement =
              (el as HTMLElement).tagName + "." + Array.from(el.classList).slice(0, 3).join(".");
            break;
          }
        }

        return { h1Left, scrollWidth, innerWidth, horizontalOverflow, overflowingElement };
      });

      const leftOk = result.h1Left != null && Math.abs(result.h1Left - expectedLeft) <= 16;
      const scrollOk = !result.horizontalOverflow;
      const cardsOk = result.overflowingElement === null;
      const pass = leftOk && scrollOk && cardsOk;

      results.push({
        width,
        page: pageDef.label,
        pass,
        h1Left: result.h1Left,
        expectedLeft,
        scrollWidth: result.scrollWidth,
        innerWidth: result.innerWidth,
        overflowEl: result.overflowingElement,
      });

      const fileName = `layout-w${width}-${pageDef.label.replace(/\//g, "-")}.png`;
      await page.screenshot({ path: `${SCREEN_DIR}/${fileName}`, fullPage: true });
    }
  }

  // Print a PASS/FAIL table.
  const header = `w       page          pass  h1Left expected scrollWidth innerWidth overflowEl`;
  console.log(header);
  console.log("-".repeat(header.length));
  for (const r of results) {
    console.log(
      `${String(r.width).padEnd(7)} ${r.page.padEnd(15)} ${String(r.pass).padEnd(5)} ${String(r.h1Left).padEnd(8)} ${String(r.expectedLeft).padEnd(8)} ${String(r.scrollWidth).padEnd(10)} ${String(r.innerWidth).padEnd(10)} ${r.overflowEl ?? "-"}`,
    );
  }

  const failures = results.filter((r) => !r.pass);
  expect(failures).toEqual([]);
});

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
