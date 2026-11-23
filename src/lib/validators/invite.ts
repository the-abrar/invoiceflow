// src/lib/validators/invite.ts
// Zod validation for team invites.

import { z } from "zod";

export const inviteSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email address")
    .max(254, "Email must be at most 254 characters"),
  role: z.enum(["MEMBER", "OWNER"] as const).default("MEMBER"),
});

export type InviteInput = z.infer<typeof inviteSchema>;
