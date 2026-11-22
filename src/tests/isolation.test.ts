// src/tests/isolation.test.ts
// TODO: Multi-tenancy isolation tests
// Each tenant-owned query must be filtered by { orgId }

import { describe, it, expect } from "vitest";

describe.skip("multi-tenancy isolation", () => {
  it.skip("queries are filtered by orgId", () => {
    expect(true).toBe(true);
  });
});
