// src/lib/permissions.ts
// Pure RBAC module. No database, no Next.js imports.
// Roles: OWNER > MEMBER. Always extend by adding entries to PERMISSIONS.

export const ROLE_RANK = { MEMBER: 1, OWNER: 2 } as const;

export type Role = (typeof ROLE_RANK)[keyof typeof ROLE_RANK] extends number
  ? keyof typeof ROLE_RANK
  : never;

export function roleAtLeast(role: Role, min: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

export type Permission =
  | "invoice:read"
  | "invoice:write"
  | "invoice:send"
  | "invoice:mark-paid"
  | "invoice:revert"
  | "invoice:delete"
  | "invoice:rotate-link"
  | "client:read"
  | "client:write"
  | "client:delete"
  | "team:read"
  | "org:update"
  | "org:delete"
  | "team:invite"
  | "team:remove"
  | "team:change-role"
  | "billing:manage";

// Minimum role required for each permission.
// Member permissions; owner-only permissions are listed separately.
export const PERMISSIONS: Readonly<Record<Permission, Role>> = {
  "invoice:read": "MEMBER",
  "invoice:write": "MEMBER",
  "invoice:send": "MEMBER",
  "invoice:mark-paid": "MEMBER",
  "invoice:revert": "OWNER",
  "invoice:delete": "OWNER",
  "invoice:rotate-link": "OWNER",
  "client:read": "MEMBER",
  "client:write": "MEMBER",
  "client:delete": "OWNER",
  "team:read": "MEMBER",
  "org:update": "OWNER",
  "org:delete": "OWNER",
  "team:invite": "OWNER",
  "team:remove": "OWNER",
  "team:change-role": "OWNER",
  "billing:manage": "OWNER",
} as const;

export function can(role: Role, permission: Permission): boolean {
  return roleAtLeast(role, PERMISSIONS[permission]);
}
