// src/lib/tenant.ts
// TODO Day 4: requireOrg(slug, minRole?) tenant guard
// - Look up Organization by slug
// - Check user membership + role
// - Return org or throw 404/403

export function requireOrg(_slug: string, _minRole?: "OWNER" | "MEMBER") {
  throw new Error("requireOrg not implemented -- Day 4");
}
