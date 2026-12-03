import { describe, it, expect } from "vitest";
import { ROLE_RANK, roleAtLeast, can, type Permission, PERMISSIONS } from "@/lib/permissions";

const memberPermissions: Permission[] = [
  "invoice:read",
  "invoice:write",
  "invoice:send",
  "invoice:mark-paid",
  "client:read",
  "client:write",
  "team:read",
];

const ownerPermissions: Permission[] = [
  "org:update",
  "org:delete",
  "team:invite",
  "team:remove",
  "team:change-role",
  "billing:manage",
  "client:delete",
  "invoice:delete",
  "invoice:revert",
  "invoice:rotate-link",
];

describe("ROLE_RANK", () => {
  it("ranks OWNER above MEMBER", () => {
    expect(ROLE_RANK.OWNER).toBeGreaterThan(ROLE_RANK.MEMBER);
  });
});

describe("roleAtLeast", () => {
  it("MEMBER is at least MEMBER", () => {
    expect(roleAtLeast("MEMBER", "MEMBER")).toBe(true);
  });

  it("OWNER is at least MEMBER", () => {
    expect(roleAtLeast("OWNER", "MEMBER")).toBe(true);
  });

  it("OWNER is at least OWNER", () => {
    expect(roleAtLeast("OWNER", "OWNER")).toBe(true);
  });

  it("MEMBER is not at least OWNER", () => {
    expect(roleAtLeast("MEMBER", "OWNER")).toBe(false);
  });
});

describe("can", () => {
  it("MEMBER can do member permissions", () => {
    for (const permission of memberPermissions) {
      expect(can("MEMBER", permission)).toBe(true);
    }
  });

  it("OWNER can do member permissions", () => {
    for (const permission of memberPermissions) {
      expect(can("OWNER", permission)).toBe(true);
    }
  });

  it("MEMBER cannot do owner permissions", () => {
    for (const permission of ownerPermissions) {
      expect(can("MEMBER", permission)).toBe(false);
    }
  });

  it("OWNER can do owner permissions", () => {
    for (const permission of ownerPermissions) {
      expect(can("OWNER", permission)).toBe(true);
    }
  });
});

describe("PERMISSIONS map", () => {
  it("maps every member permission to MEMBER", () => {
    for (const permission of memberPermissions) {
      expect(PERMISSIONS[permission]).toBe("MEMBER");
    }
  });

  it("maps every owner permission to OWNER", () => {
    for (const permission of ownerPermissions) {
      expect(PERMISSIONS[permission]).toBe("OWNER");
    }
  });

  it("covers all declared permissions exactly once", () => {
    const all: Permission[] = [...memberPermissions, ...ownerPermissions];
    expect(Object.keys(PERMISSIONS).sort()).toEqual([...new Set(all)].sort());
  });
});
