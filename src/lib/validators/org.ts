// src/lib/validators/org.ts
import { z } from "zod";

export const createOrgSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(60, "Name must be at most 60 characters"),
});

export type CreateOrgInput = z.infer<typeof createOrgSchema>;
